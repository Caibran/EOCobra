package com.eocobra.handlers;

import com.eocobra.game.MapInstance;
import com.eocobra.net.*;
import com.eocobra.utils.*;
import dev.cirras.data.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import java.util.*;

public final class RefreshHandler {
    private RefreshHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.REFRESH, PacketAction.REQUEST, RefreshHandler::request, "playing", 1.0);
    }

    @SuppressWarnings("unchecked")
    private static void request(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var chr = client.character;
        int mapId = n(chr, "mapId");
        List<EOClient> nearby = new ArrayList<>();
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.state == ClientState.PLAYING && oc.character != null && n(oc.character, "mapId") == mapId)
                nearby.add(oc);
        }
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.REPLY.asInteger());
        w.addByte(PacketFamily.REFRESH.asInteger());
        w.addChar(nearby.size());
        w.addByte(255);
        for (EOClient nc : nearby) {
            if (nc.character == null)
                continue;
            WelcomeHandler.writePlayerAppearance(w, nc, nc.character);
        }
        var mapInst = client.getServer().getMapManager().get(mapId);
        if (mapInst != null) {
            for (var npc : mapInst.getNpcs()) {
                if (!npc.alive)
                    continue;
                w.addChar(npc.index);
                w.addShort(npc.id);
                w.addChar(npc.x);
                w.addChar(npc.y);
                w.addChar(npc.direction);
            }
        }
        w.addByte(255);
        client.send(w);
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
