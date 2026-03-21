package com.eocobra.handlers;

import com.eocobra.game.MapInstance;
import com.eocobra.net.*;
import com.eocobra.utils.*;
import dev.cirras.data.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import dev.cirras.protocol.net.server.*;
import java.nio.file.*;
import java.util.*;

public final class WalkHandler {
    private WalkHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.WALK, PacketAction.PLAYER, WalkHandler::walkPlayer, "playing", 0.4);
        h.register(PacketFamily.WALK, PacketAction.ADMIN, WalkHandler::walkAdmin, "playing", 0.4);
        h.register(PacketFamily.WALK, PacketAction.SPEC, WalkHandler::walkAdmin, "playing", 0.4);
    }

    static int[] targetPos(int x, int y, int dir) {
        return switch (dir) {
            case 0 -> new int[] { x, y + 1 };
            case 1 -> new int[] { x - 1, y };
            case 2 -> new int[] { x, y - 1 };
            case 3 -> new int[] { x + 1, y };
            default -> new int[] { x, y };
        };
    }

    @SuppressWarnings("unchecked")
    static void executeWarp(EOClient client, MapInstance.WarpData warp) {
        var chr = client.character;
        int oldMapId = n(chr, "mapId");
        boolean isSameMap = oldMapId == warp.destMap();
        chr.put("mapId", warp.destMap());
        chr.put("x", warp.destX());
        chr.put("y", warp.destY());
        chr.put("sitting", 0);
        client.getServer().getMapManager().get(warp.destMap());
        EoWriter ww = new EoWriter();
        ww.addByte(PacketAction.REQUEST.asInteger());
        ww.addByte(PacketFamily.WARP.asInteger());
        if (isSameMap) {
            ww.addChar(1);
            ww.addShort(warp.destMap());
            ww.addChar(warp.destX());
            ww.addChar(warp.destY());
        } else {
            ww.addChar(2);
            ww.addShort(warp.destMap());
            String mapsDir = client.getServer().getConfig().getAsJsonObject("data").get("mapsDir").getAsString();
            byte[] mapData = WelcomeHandler.readFileBytes(
                    Path.of(mapsDir, String.format("%05d.emf", warp.destMap())).toAbsolutePath().toString());
            WelcomeHandler.addRid(ww, mapData);
            WelcomeHandler.addThreeSize(ww, mapData);
            ww.addChar(0);
            ww.addChar(0);
        }
        client.send(ww);
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "mapId") != oldMapId)
                continue;
            EoWriter rw = new EoWriter();
            rw.addByte(PacketAction.REMOVE.asInteger());
            rw.addByte(PacketFamily.PLAYERS.asInteger());
            rw.addShort(client.id);
            oc.send(rw);
        }
        if (!isSameMap) {
            for (EOClient oc : client.getServer().getClients().values()) {
                if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                    continue;
                if (n(oc.character, "mapId") != warp.destMap())
                    continue;
                EoWriter aw = new EoWriter();
                aw.addByte(PacketAction.AGREE.asInteger());
                aw.addByte(PacketFamily.PLAYERS.asInteger());
                WelcomeHandler.writePlayerAppearance(aw, client, chr);
                oc.send(aw);
            }
        }
    }

    @SuppressWarnings("unchecked")
    private static void walkPlayer(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = WalkPlayerClientPacket.deserialize(reader);
        int direction = packet.getWalkAction().getDirection().asInteger();
        var chr = client.character;
        if (n(chr, "sitting") != 0 || direction > 3)
            return;
        int[] tp = targetPos(n(chr, "x"), n(chr, "y"), direction);
        var mapInst = client.getServer().getMapManager().get(n(chr, "mapId"));
        if (tp[0] < 0 || tp[1] < 0 || (mapInst != null && (tp[0] >= mapInst.width || tp[1] >= mapInst.height)))
            return;
        if (mapInst != null) {
            var warp = mapInst.getWarp(tp[0], tp[1]);
            if (warp != null) {
                if (n(chr, "level") < warp.levelRequired())
                    return;
                executeWarp(client, warp);
                return;
            }
            if (!mapInst.canWalk(tp[0], tp[1], client.id, client.getServer().getClients()))
                return;
            var spike = mapInst.isSpike(tp[0], tp[1]);
            if (spike != null) {
                int damage = Math.max(1, n(chr, "maxHp") / 10);
                chr.put("hp", Math.max(0, n(chr, "hp") - damage));
                EoWriter hw = new EoWriter();
                hw.addByte(PacketAction.PLAYER.asInteger());
                hw.addByte(PacketFamily.EFFECT.asInteger());
                hw.addShort(damage);
                hw.addShort(n(chr, "hp"));
                hw.addShort(n(chr, "maxHp"));
                client.send(hw);
                if (n(chr, "hp") <= 0)
                    return;
            }
        }
        chr.put("x", tp[0]);
        chr.put("y", tp[1]);
        chr.put("direction", direction);
        broadcastWalk(client, direction);
    }

    @SuppressWarnings("unchecked")
    private static void walkAdmin(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        if (n(client.character, "admin") < 2) {
            walkPlayer(client, reader);
            return;
        }
        var packet = WalkAdminClientPacket.deserialize(reader);
        int direction = packet.getWalkAction().getDirection().asInteger();
        var chr = client.character;
        if (direction > 3)
            return;
        int[] tp = targetPos(n(chr, "x"), n(chr, "y"), direction);
        chr.put("x", tp[0]);
        chr.put("y", tp[1]);
        chr.put("direction", direction);
        broadcastWalk(client, direction);
    }

    static void broadcastWalk(EOClient client, int direction) {
        var chr = client.character;
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "mapId") != n(chr, "mapId"))
                continue;
            EoWriter w = new EoWriter();
            w.addByte(PacketAction.PLAYER.asInteger());
            w.addByte(PacketFamily.WALK.asInteger());
            w.addShort(client.id);
            w.addChar(direction);
            w.addChar(n(chr, "x"));
            w.addChar(n(chr, "y"));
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
}
