package com.eocobra.handlers;

import com.eocobra.net.*;
import static com.eocobra.utils.CharacterUtils.*;
import dev.cirras.data.EoReader;
import dev.cirras.protocol.Direction;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import dev.cirras.protocol.net.server.*;

public final class FaceHandler {
    private FaceHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.FACE, PacketAction.PLAYER, FaceHandler::player, "playing", 0.15);
    }

    private static void player(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = FacePlayerClientPacket.deserialize(reader);
        int direction = packet.getDirection().asInteger();
        if (direction > 3)
            return;
        client.character.put("direction", direction);
        var reply = new FacePlayerServerPacket();
        reply.setPlayerId(client.id);
        reply.setDirection(Direction.fromInteger(direction));
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "mapId") != n(client.character, "mapId"))
                continue;
            oc.sendPacket(reply);
        }
    }
}
