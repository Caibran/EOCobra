package com.eocobra.handlers;

import com.eocobra.net.*;
import dev.cirras.data.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import java.util.*;

public final class DoorHandler {
    private DoorHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.DOOR, PacketAction.OPEN, DoorHandler::open, "playing", 0);
    }

    private static void open(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = DoorOpenClientPacket.deserialize(reader);
        var chr = client.character;
        var mapInst = client.getServer().getMapManager().get(n(chr, "mapId"));
        if (mapInst == null)
            return;
        var warp = mapInst.getWarp(packet.getCoords().getX(), packet.getCoords().getY());
        if (warp == null || warp.door() == 0)
            return;
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "mapId") != n(chr, "mapId"))
                continue;
            EoWriter w = new EoWriter();
            w.addByte(PacketAction.OPEN.asInteger());
            w.addByte(PacketFamily.DOOR.asInteger());
            w.addChar(packet.getCoords().getX());
            w.addChar(packet.getCoords().getY());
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
