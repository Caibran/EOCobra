package com.eocobra.handlers;

import com.eocobra.net.*;
import dev.cirras.data.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import java.util.*;

public final class EmoteHandler {
    private EmoteHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.EMOTE, PacketAction.REPORT, EmoteHandler::report, "playing", 0.2);
    }

    private static void report(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = EmoteReportClientPacket.deserialize(reader);
        int emote = packet.getEmote().asInteger();
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "mapId") != n(client.character, "mapId"))
                continue;
            EoWriter w = new EoWriter();
            w.addByte(PacketAction.PLAYER.asInteger());
            w.addByte(PacketFamily.EMOTE.asInteger());
            w.addShort(client.id);
            w.addChar(emote);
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
