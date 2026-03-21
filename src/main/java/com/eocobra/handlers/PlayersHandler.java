package com.eocobra.handlers;

import com.eocobra.net.*;
import dev.cirras.data.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import java.util.*;

public final class PlayersHandler {
    private PlayersHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.PLAYERS, PacketAction.ACCEPT, PlayersHandler::accept, "playing", 0);
        h.register(PacketFamily.PLAYERS, PacketAction.LIST, PlayersHandler::list, "playing", 0);
        h.register(PacketFamily.PLAYERS, PacketAction.REQUEST, PlayersHandler::list, "playing", 0);
    }

    private static void accept(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = PlayersAcceptClientPacket.deserialize(reader);
        String name = packet.getName().toLowerCase();
        EOClient target = null;
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.state == ClientState.PLAYING && oc.character != null
                    && name.equals(s(oc.character, "name").toLowerCase())) {
                target = oc;
                break;
            }
        }
        EoWriter w = new EoWriter();
        if (target != null && target.character != null) {
            w.addByte(
                    n(target.character, "mapId") == n(client.character, "mapId") ? PacketAction.PONG.asInteger() : 240);
        } else {
            w.addByte(PacketAction.PING.asInteger());
        }
        w.addByte(PacketFamily.PLAYERS.asInteger());
        w.addString(name);
        client.send(w);
    }

    private static void list(EOClient client, EoReader reader) {
        List<EOClient> players = new ArrayList<>();
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.state == ClientState.PLAYING && oc.character != null)
                players.add(oc);
        }
        EoWriter w = new EoWriter();
        w.addByte(1);
        w.addByte(PacketFamily.INIT.asInteger());
        w.addChar(2);
        w.addShort(players.size());
        w.addByte(255);
        for (EOClient p : players) {
            var pc = p.character;
            w.addString(s(pc, "name"));
            w.addByte(255);
            w.addString(s(pc, "title"));
            w.addByte(255);
            w.addChar(0);
            int icon = 0;
            int admin = n(pc, "admin");
            if (admin >= 4)
                icon = 5;
            else if (admin >= 1)
                icon = 4;
            w.addChar(icon);
            w.addChar(n(pc, "clas"));
            w.addString(s(pc, "guildTag").isEmpty() ? "   " : s(pc, "guildTag"));
            w.addByte(255);
        }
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
