package com.eocobra.handlers;

import com.eocobra.game.MapInstance;
import com.eocobra.net.*;
import static com.eocobra.utils.CharacterUtils.*;
import dev.cirras.data.*;
import dev.cirras.protocol.*;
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

    static void executeWarp(EOClient client, MapInstance.WarpData warp) {
        var chr = client.character;
        int oldMapId = n(chr, "mapId");
        boolean isSameMap = oldMapId == warp.destMap();
        chr.put("mapId", warp.destMap());
        chr.put("x", warp.destX());
        chr.put("y", warp.destY());
        chr.put("sitting", 0);
        client.getServer().getMapManager().get(warp.destMap());

        // Build eolib WarpRequestServerPacket
        var warpPacket = new WarpRequestServerPacket()
                .setMapId(warp.destMap())
                .setSessionId(client.id);

        if (isSameMap) {
            warpPacket.setWarpType(WarpType.LOCAL);
            // LOCAL warp has no extra type data
        } else {
            warpPacket.setWarpType(WarpType.MAP_SWITCH);
            String mapsDir = client.getServer().getConfigLoader().getString("data.mapsDir", "./data/maps");
            byte[] mapData = WelcomeHandler.readFileBytes(
                    Path.of(mapsDir, String.format("%05d.emf", warp.destMap())).toAbsolutePath().toString());
            // Extract map RID from EMF header bytes 3-6 as 2 EO-decoded shorts
            List<Integer> mapRid = extractMapRid(mapData);
            int mapFileSize = mapData != null ? mapData.length : 0;
            var mapSwitchData = new WarpRequestServerPacket.WarpTypeDataMapSwitch()
                    .setMapRid(mapRid)
                    .setMapFileSize(mapFileSize);
            warpPacket.setWarpTypeData(mapSwitchData);
            // Store warp animation for WarpHandler.accept() follow-up
            chr.put("warpAnim", 0); // NONE animation for normal warps
        }
        client.sendPacket(warpPacket);

        // Remove player from old map for other players using typed packet
        var removePacket = new PlayersRemoveServerPacket()
                .setPlayerId(client.id);
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "mapId") != oldMapId)
                continue;
            oc.sendPacket(removePacket);
        }

        // Add player to new map for other players (only on map switch)
        if (!isSameMap) {
            for (EOClient oc : client.getServer().getClients().values()) {
                if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                    continue;
                if (n(oc.character, "mapId") != warp.destMap())
                    continue;
                // PlayersAgreeServerPacket uses NearbyInfo, but for a single player
                // joining we use the existing raw appearance method since building
                // full NearbyInfo for a single join announcement is complex
                EoWriter aw = new EoWriter();
                aw.addByte(PacketAction.AGREE.asInteger());
                aw.addByte(PacketFamily.PLAYERS.asInteger());
                WelcomeHandler.writePlayerAppearance(aw, client, chr);
                oc.send(aw);
            }
        }
    }

    /**
     * Extract map RID from EMF header bytes 3-6 as two EO-decoded short values.
     * EMF bytes 3-4 form one EO short, bytes 5-6 form another.
     */
    static List<Integer> extractMapRid(byte[] data) {
        if (data == null || data.length < 7) {
            return List.of(0, 0);
        }
        // Decode two EO shorts from raw bytes
        EoReader ridReader = new EoReader(new byte[] {
                data[3], data[4], data[5], data[6]
        });
        int rid1 = ridReader.getShort();
        int rid2 = ridReader.getShort();
        return List.of(rid1, rid2);
    }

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
                if (warp.levelRequired() > 0 && n(chr, "level") < warp.levelRequired()) {
                    // Send feedback instead of silent fail
                    EoWriter msg = new EoWriter();
                    msg.addByte(PacketAction.SERVER.asInteger());
                    msg.addByte(PacketFamily.TALK.asInteger());
                    msg.addString("You must be level " + warp.levelRequired() + " to enter here.");
                    client.send(msg);
                    return;
                }
                // Door warps require the door to be opened first
                if (warp.door() > 0 && !mapInst.isDoorOpen(tp[0], tp[1]))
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
        // Auto-sit when stepping onto a chair tile — use Chair packets
        if (mapInst != null && mapInst.isChair(tp[0], tp[1])) {
            int chairDir = mapInst.getChairDirection(tp[0], tp[1]);
            if (chairDir >= 0) {
                chr.put("sitting", 1);
                chr.put("direction", chairDir);
                broadcastChairSit(client, chairDir);
            }
        }
    }

    /** Broadcast a chair sit to self (CHAIR_REPLY) and others (CHAIR_PLAYER). */
    static void broadcastChairSit(EOClient client, int direction) {
        var chr = client.character;
        var coords = new Coords().setX(n(chr, "x")).setY(n(chr, "y"));
        var dir = Direction.fromInteger(direction);

        // Send CHAIR_REPLY to self
        client.sendPacket(new ChairReplyServerPacket()
                .setPlayerId(client.id)
                .setCoords(coords)
                .setDirection(dir));

        // Send CHAIR_PLAYER to others
        var otherPacket = new ChairPlayerServerPacket()
                .setPlayerId(client.id)
                .setCoords(coords)
                .setDirection(dir);
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "mapId") != n(chr, "mapId"))
                continue;
            oc.sendPacket(otherPacket);
        }
    }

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

}
