package com.eocobra.handlers;

import com.eocobra.net.*;
import dev.cirras.data.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import java.util.*;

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
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "mapId") != n(client.character, "mapId"))
                continue;
            EoWriter w = new EoWriter();
            w.addByte(PacketAction.PLAYER.asInteger());
            w.addByte(PacketFamily.FACE.asInteger());
            w.addShort(client.id);
            w.addChar(direction);
            oc.send(w);
        }
    }

    static int n(Map<String, Object> m, String k) {
        Object v = m.get(k);
        return v instanceof Number nn ? nn.intValue() : 0;
    }

    static String s(Map<String, Object> m, String k) {
        Object v = m.get(k);
        return v != null ? v.toString() : "";
    }

    static long l(Map<String, Object> m, String k) {
        Object v = m.get(k);
        return v instanceof Number nn ? nn.longValue() : 0;
    }
}
