package com.eocobra.handlers;

import com.eocobra.net.*;
import com.eocobra.utils.*;
import dev.cirras.data.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import java.nio.file.*;
import java.util.*;

public final class WarpHandler {
    private WarpHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.WARP, PacketAction.ACCEPT, WarpHandler::accept, "playing", 0);
        h.register(PacketFamily.WARP, PacketAction.TAKE, WarpHandler::take, "playing", 0.15);
    }

    @SuppressWarnings("unchecked")
    private static void accept(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        WarpAcceptClientPacket.deserialize(reader);
        var chr = client.character;
        Object warpAnimObj = chr.get("warpAnim");
        int anim = warpAnimObj instanceof Number nn ? nn.intValue() : -1;
        if (anim == -1)
            return;
        chr.put("warpAnim", -1);
        int mapId = n(chr, "mapId");
        var mapInst = client.getServer().getMapManager().get(mapId);
        List<EOClient> nearby = new ArrayList<>();
        nearby.add(client);
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "mapId") != mapId)
                continue;
            nearby.add(oc);
        }
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.AGREE.asInteger());
        w.addByte(PacketFamily.WARP.asInteger());
        w.addChar(2);
        w.addShort(mapId);
        w.addChar(anim);
        w.addChar(nearby.size());
        w.addByte(255);
        for (EOClient nc : nearby) {
            if (nc.character == null)
                continue;
            WelcomeHandler.writePlayerAppearance(w, nc, nc.character);
        }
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

    private static void take(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        WarpTakeClientPacket.deserialize(reader);
        int mapId = n(client.character, "mapId");
        String mapsDir = client.getServer().getConfig().getAsJsonObject("data").get("mapsDir").getAsString();
        byte[] fileData = WelcomeHandler
                .readFileBytes(Path.of(mapsDir, String.format("%05d.emf", mapId)).toAbsolutePath().toString());
        if (fileData == null) {
            Logger.warn("DATA", "Warp_Take: Map file not found for " + mapId);
            return;
        }
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.INIT.asInteger());
        w.addByte(PacketFamily.INIT.asInteger());
        w.addChar(3);
        for (byte b : fileData)
            w.addByte(b & 0xFF);
        client.send(w);
        Logger.dim("DATA", "Sent MAP file (" + fileData.length + " bytes) for warp to map " + mapId);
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
