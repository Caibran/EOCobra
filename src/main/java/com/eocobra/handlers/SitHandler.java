package com.eocobra.handlers;

import com.eocobra.net.*;
import static com.eocobra.utils.CharacterUtils.*;
import dev.cirras.data.*;
import dev.cirras.protocol.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import dev.cirras.protocol.net.server.*;

public final class SitHandler {
    private SitHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.SIT, PacketAction.REQUEST, SitHandler::request, "playing", 0.3);
    }

    private static void request(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = SitRequestClientPacket.deserialize(reader);
        var chr = client.character;
        var sitAction = packet.getSitAction();

        if (sitAction.asEnum() == SitAction.Enum.STAND) {
            // Standing up
            if (n(chr, "sitting") == 0)
                return; // already standing
            chr.put("sitting", 0);

            // Send SIT_CLOSE to the requesting player (self)
            var selfPacket = new SitCloseServerPacket()
                    .setPlayerId(client.id)
                    .setCoords(new Coords().setX(n(chr, "x")).setY(n(chr, "y")));
            client.sendPacket(selfPacket);

            // Send SIT_REMOVE to all other players on the same map
            var otherPacket = new SitRemoveServerPacket()
                    .setPlayerId(client.id)
                    .setCoords(new Coords().setX(n(chr, "x")).setY(n(chr, "y")));
            for (EOClient oc : client.getServer().getClients().values()) {
                if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                    continue;
                if (n(oc.character, "mapId") != n(chr, "mapId"))
                    continue;
                oc.sendPacket(otherPacket);
            }
        } else if (sitAction.asEnum() == SitAction.Enum.SIT) {
            // Sitting down on ground — only if NOT on a chair tile
            var mapInst = client.getServer().getMapManager().get(n(chr, "mapId"));
            if (mapInst != null && mapInst.isChair(n(chr, "x"), n(chr, "y")))
                return; // On a chair tile — use ChairHandler instead
            chr.put("sitting", 1);

            // Send SIT_REPLY to the requesting player (self)
            var selfPacket = new SitReplyServerPacket()
                    .setPlayerId(client.id)
                    .setCoords(new Coords().setX(n(chr, "x")).setY(n(chr, "y")))
                    .setDirection(Direction.fromInteger(n(chr, "direction")));
            client.sendPacket(selfPacket);

            // Send SIT_PLAYER to all other players on the same map
            var otherPacket = new SitPlayerServerPacket()
                    .setPlayerId(client.id)
                    .setCoords(new Coords().setX(n(chr, "x")).setY(n(chr, "y")))
                    .setDirection(Direction.fromInteger(n(chr, "direction")));
            for (EOClient oc : client.getServer().getClients().values()) {
                if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                    continue;
                if (n(oc.character, "mapId") != n(chr, "mapId"))
                    continue;
                oc.sendPacket(otherPacket);
            }
        }
    }

}
