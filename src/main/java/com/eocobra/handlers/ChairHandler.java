package com.eocobra.handlers;

import com.eocobra.net.*;
import static com.eocobra.utils.CharacterUtils.*;
import dev.cirras.data.*;
import dev.cirras.protocol.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import dev.cirras.protocol.net.client.ChairRequestClientPacket.SitActionDataSit;
import dev.cirras.protocol.net.server.*;

public final class ChairHandler {
    private ChairHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.CHAIR, PacketAction.REQUEST, ChairHandler::request, "playing", 0.3);
    }

    private static void request(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = ChairRequestClientPacket.deserialize(reader);
        var chr = client.character;
        int sitAction = packet.getSitAction().asInteger();
        var mapInst = client.getServer().getMapManager().get(n(chr, "mapId"));

        if (sitAction == 1) { // Sit down on chair
            if (!(packet.getSitActionData() instanceof SitActionDataSit sitData))
                return;
            int chairX = sitData.getCoords().getX();
            int chairY = sitData.getCoords().getY();
            if (mapInst == null || !mapInst.isChair(chairX, chairY))
                return;
            // Must be adjacent or on the chair tile
            int dist = Math.abs(n(chr, "x") - chairX) + Math.abs(n(chr, "y") - chairY);
            if (dist > 1)
                return;
            int chairDir = mapInst.getChairDirection(chairX, chairY);
            if (chairDir < 0)
                return;
            // Move player onto the chair tile and sit
            chr.put("x", chairX);
            chr.put("y", chairY);
            chr.put("direction", chairDir);
            chr.put("sitting", 1);

            // Send CHAIR_REPLY to self
            var selfPacket = new ChairReplyServerPacket()
                    .setPlayerId(client.id)
                    .setCoords(new Coords().setX(chairX).setY(chairY))
                    .setDirection(Direction.fromInteger(chairDir));
            client.sendPacket(selfPacket);

            // Send CHAIR_PLAYER to all other players on the same map
            var otherPacket = new ChairPlayerServerPacket()
                    .setPlayerId(client.id)
                    .setCoords(new Coords().setX(chairX).setY(chairY))
                    .setDirection(Direction.fromInteger(chairDir));
            broadcastToOthers(client, otherPacket);

        } else { // Stand up from chair (sitAction == 2)
            if (n(chr, "sitting") == 0)
                return;
            chr.put("sitting", 0);

            // Send CHAIR_CLOSE to self
            var selfPacket = new ChairCloseServerPacket()
                    .setPlayerId(client.id)
                    .setCoords(new Coords().setX(n(chr, "x")).setY(n(chr, "y")));
            client.sendPacket(selfPacket);

            // Send CHAIR_REMOVE to all other players on the same map
            var otherPacket = new ChairRemoveServerPacket()
                    .setPlayerId(client.id)
                    .setCoords(new Coords().setX(n(chr, "x")).setY(n(chr, "y")));
            broadcastToOthers(client, otherPacket);
        }
    }

    private static void broadcastToOthers(EOClient client, dev.cirras.protocol.net.Packet packet) {
        var chr = client.character;
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "mapId") != n(chr, "mapId"))
                continue;
            oc.sendPacket(packet);
        }
    }
}
