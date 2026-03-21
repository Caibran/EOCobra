package com.eocobra.handlers;

import com.eocobra.net.*;
import dev.cirras.data.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import java.util.*;

public final class SitHandler {
    private SitHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.SIT, PacketAction.REQUEST, SitHandler::request, "playing", 0.3);
    }

    private static void request(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        SitRequestClientPacket.deserialize(reader);
        var chr = client.character;
        int sitting = n(chr, "sitting") == 0 ? 1 : 0;
        chr.put("sitting", sitting);
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "mapId") != n(chr, "mapId"))
                continue;
            EoWriter w = new EoWriter();
            w.addByte(PacketAction.PLAYER.asInteger());
            w.addByte(PacketFamily.SIT.asInteger());
            w.addShort(client.id);
            w.addChar(n(chr, "x"));
            w.addChar(n(chr, "y"));
            w.addChar(n(chr, "direction"));
            w.addChar(sitting);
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
