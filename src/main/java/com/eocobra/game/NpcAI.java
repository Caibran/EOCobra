package com.eocobra.game;

import com.eocobra.net.ClientState;
import com.eocobra.net.EOClient;
import com.eocobra.net.EOServer;
import com.eocobra.utils.HashUtil;
import com.eocobra.utils.Logger;
import dev.cirras.data.EoWriter;
import dev.cirras.protocol.net.PacketAction;
import dev.cirras.protocol.net.PacketFamily;

import java.util.*;

/**
 * NPC AI controller — handles NPC movement, aggression, combat, and drops.
 */
public class NpcAI {
    private final EOServer server;
    private int moveTick = 0;
    private int actionTick = 0;
    private int speechTick = 0;

    public NpcAI(EOServer server) {
        this.server = server;
    }

    public void tick() {
        moveTick++;
        actionTick++;
        speechTick++;
        for (MapInstance map : server.getMapManager().getLoadedMaps()) {
            tickMap(map);
        }
    }

    private void tickMap(MapInstance map) {
        for (var npc : map.getNpcs()) {
            if (!npc.alive) {
                if (npc.respawnCounter > 0) {
                    npc.respawnCounter--;
                    if (npc.respawnCounter <= 0)
                        respawnNpc(map, npc);
                }
                continue;
            }
            if (moveTick % 20 == 0)
                moveNpc(map, npc);
            if (actionTick % 10 == 0)
                checkAggro(map, npc);
            if (speechTick % 1200 == 0)
                trySpeech(map, npc);
        }
    }

    private void moveNpc(MapInstance map, MapInstance.NpcInstance npc) {
        if (Math.random() > 0.3)
            return;
        if (npc.spawnType == 7)
            return;
        int direction = HashUtil.randInt(0, 3);
        int newX = npc.x, newY = npc.y;
        switch (direction) {
            case 0 -> newY++;
            case 1 -> newX--;
            case 2 -> newY--;
            case 3 -> newX++;
        }
        int maxWander = 5;
        if (Math.abs(newX - npc.spawnX) > maxWander || Math.abs(newY - npc.spawnY) > maxWander)
            return;
        if (!map.isWalkable(newX, newY))
            return;
        if (map.isOccupiedByPlayer(newX, newY, -1, server.getClients()))
            return;
        for (var other : map.getNpcs()) {
            if (other.index == npc.index)
                continue;
            if (other.alive && other.x == newX && other.y == newY)
                return;
        }
        npc.x = newX;
        npc.y = newY;
        npc.direction = direction;
        broadcastNpcMove(map, npc, direction);
    }

    private void broadcastNpcMove(MapInstance map, MapInstance.NpcInstance npc, int direction) {
        for (EOClient client : server.getClients().values()) {
            if (client.state != ClientState.PLAYING)
                continue;
            if (client.character == null || getInt(client.character, "mapId") != map.id)
                continue;
            EoWriter w = new EoWriter();
            w.addByte(PacketAction.PLAYER.asInteger());
            w.addByte(PacketFamily.NPC.asInteger());
            w.addChar(npc.index);
            w.addChar(npc.x);
            w.addChar(npc.y);
            w.addChar(direction);
            w.addByte(255);
            w.addByte(255);
            w.addByte(255);
            client.send(w);
        }
    }

    private void checkAggro(MapInstance map, MapInstance.NpcInstance npc) {
        var enfData = server.getGameData().getNpc(npc.id);
        if (enfData == null)
            return;
        if (npc.spawnType != 0)
            return;
        EOClient closestClient = null;
        int closestDist = Integer.MAX_VALUE;
        for (EOClient client : server.getClients().values()) {
            if (client.state != ClientState.PLAYING || client.character == null)
                continue;
            if (getInt(client.character, "mapId") != map.id)
                continue;
            if (getInt(client.character, "hidden") != 0)
                continue;
            int dx = Math.abs(getInt(client.character, "x") - npc.x);
            int dy = Math.abs(getInt(client.character, "y") - npc.y);
            int dist = dx + dy;
            if (dist <= 5 && dist < closestDist) {
                closestDist = dist;
                closestClient = client;
            }
        }
        if (closestClient == null)
            return;
        if (closestDist <= 1) {
            npcAttack(map, npc, closestClient);
        } else {
            int dx = getInt(closestClient.character, "x") - npc.x;
            int dy = getInt(closestClient.character, "y") - npc.y;
            int dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 3 : 1) : (dy > 0 ? 0 : 2);
            int newX = npc.x, newY = npc.y;
            switch (dir) {
                case 0 -> newY++;
                case 1 -> newX--;
                case 2 -> newY--;
                case 3 -> newX++;
            }
            if (map.isWalkable(newX, newY) && !map.isOccupiedByNpc(newX, newY)) {
                npc.x = newX;
                npc.y = newY;
                npc.direction = dir;
                broadcastNpcMove(map, npc, dir);
            }
        }
    }

    private void npcAttack(MapInstance map, MapInstance.NpcInstance npc, EOClient client) {
        var chr = client.character;
        if (chr == null)
            return;
        var enfData = server.getGameData().getNpc(npc.id);
        if (enfData == null)
            return;
        int baseDam = HashUtil.randInt(enfData.getMinDamage(), enfData.getMaxDamage());
        int defense = getInt(chr, "armor");
        int damage = Math.max(0, baseDam - defense / 2);
        int hp = getInt(chr, "hp");
        int limitDamage = Math.min(damage, hp);
        chr.put("hp", hp - limitDamage);
        int dx = getInt(chr, "x") - npc.x;
        int dy = getInt(chr, "y") - npc.y;
        npc.direction = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 3 : 1) : (dy > 0 ? 0 : 2);
        int maxHp = getInt(chr, "maxHp");
        int hpPercent = maxHp > 0 ? Math.max(0, Math.min(100, Math.round((float) getInt(chr, "hp") * 100 / maxHp))) : 0;
        for (EOClient other : server.getClients().values()) {
            if (other.id == client.id)
                continue;
            if (other.state != ClientState.PLAYING || other.character == null)
                continue;
            if (getInt(other.character, "mapId") != map.id)
                continue;
            EoWriter w = new EoWriter();
            w.addByte(PacketAction.PLAYER.asInteger());
            w.addByte(PacketFamily.NPC.asInteger());
            w.addByte(255);
            w.addChar(npc.index);
            w.addChar(1 + (getInt(chr, "hp") == 0 ? 1 : 0));
            w.addChar(npc.direction);
            w.addShort(client.id);
            w.addThree(damage);
            w.addThree(hpPercent);
            w.addByte(255);
            w.addByte(255);
            other.send(w);
        }
        EoWriter tw = new EoWriter();
        tw.addByte(PacketAction.PLAYER.asInteger());
        tw.addByte(PacketFamily.NPC.asInteger());
        tw.addByte(255);
        tw.addChar(npc.index);
        tw.addChar(1 + (getInt(chr, "hp") == 0 ? 1 : 0));
        tw.addChar(npc.direction);
        tw.addShort(client.id);
        tw.addThree(damage);
        tw.addThree(hpPercent);
        tw.addByte(255);
        tw.addByte(255);
        tw.addShort(getInt(chr, "hp"));
        tw.addShort(getInt(chr, "tp"));
        client.send(tw);
        if (getInt(chr, "hp") <= 0)
            handlePlayerDeath(client);
    }

    private void handlePlayerDeath(EOClient client) {
        var chr = client.character;
        if (chr == null)
            return;
        var spawnPoint = server.getConfigLoader().getSpawnPoint(getInt(chr, "level"));
        int respawnMap = spawnPoint != null ? getInt(spawnPoint, "map") : 192;
        int respawnX = spawnPoint != null ? getInt(spawnPoint, "x") : 7;
        int respawnY = spawnPoint != null ? getInt(spawnPoint, "y") : 6;
        Object expLossRate = server.getConfigLoader().getFormulas().getOrDefault("expLoss", 0.05);
        double expLossD = expLossRate instanceof Number n ? n.doubleValue() : 0.05;
        int expLoss = (int) Math.floor(getInt(chr, "exp") * expLossD);
        chr.put("exp", Math.max(0, getInt(chr, "exp") - expLoss));
        for (EOClient other : server.getClients().values()) {
            if (other.id == client.id || other.state != ClientState.PLAYING || other.character == null)
                continue;
            if (getInt(other.character, "mapId") != getInt(chr, "mapId"))
                continue;
            EoWriter w = new EoWriter();
            w.addByte(0x04);
            w.addByte(0x11);
            w.addShort(client.id);
            other.send(w);
        }
        chr.put("mapId", respawnMap);
        chr.put("x", respawnX);
        chr.put("y", respawnY);
        chr.put("hp", getInt(chr, "maxHp"));
        chr.put("tp", getInt(chr, "maxTp"));
        EoWriter rw = new EoWriter();
        rw.addByte(0x02);
        rw.addByte(0x1D);
        rw.addInt(getInt(chr, "exp"));
        rw.addShort(getInt(chr, "karma"));
        rw.addChar(getInt(chr, "level"));
        client.send(rw);
        EoWriter ww = new EoWriter();
        ww.addByte(0x01);
        ww.addByte(0x1C);
        ww.addShort(respawnMap);
        ww.addChar(respawnX);
        ww.addChar(respawnY);
        client.send(ww);
    }

    public void killNpc(MapInstance map, MapInstance.NpcInstance npc, EOClient killerClient, int damage) {
        var chr = killerClient.character;
        if (chr == null)
            return;
        npc.alive = false;
        npc.respawnCounter = npc.respawnTime > 0 ? npc.respawnTime : 60;
        var enfData = server.getGameData().getNpc(npc.id);
        int expGain = 0;
        if (enfData != null) {
            expGain = enfData.getExperience();
            chr.put("exp", getInt(chr, "exp") + expGain);
        }
        chr.put("exp", Math.min(getInt(chr, "exp"), 2000000000));
        boolean levelUp = false;
        String expFormula = String
                .valueOf(server.getConfigLoader().getFormulas().getOrDefault("expFormula", "level * level * 100"));
        int expNeeded = Math.max(1, Formulas.evaluateFormula(expFormula, Map.of("level", getInt(chr, "level"))));
        if (getInt(chr, "exp") >= expNeeded && getInt(chr, "level") < 200) {
            levelUp = true;
            chr.put("level", getInt(chr, "level") + 1);
            chr.put("statpoints", getInt(chr, "statpoints") + 3);
            chr.put("skillpoints", getInt(chr, "skillpoints") + 1);
        }
        int dropUID = 0, dropID = 0, dropAmount = 0;
        var drops = server.getConfigLoader().getDrops().get(npc.id);
        if (drops != null) {
            for (var drop : drops) {
                double roll = Math.random() * 100;
                double rate = drop.get("rate") instanceof Number n ? n.doubleValue() : 0;
                if (roll < rate) {
                    int minAmt = drop.get("minAmount") instanceof Number n ? n.intValue() : 1;
                    int maxAmt = drop.get("maxAmount") instanceof Number n ? n.intValue() : 1;
                    int itemId = drop.get("itemId") instanceof Number n ? n.intValue() : 0;
                    int amount = HashUtil.randInt(minAmt, maxAmt);
                    dropUID = map.addGroundItem(itemId, amount, npc.x, npc.y, killerClient.id);
                    dropID = itemId;
                    dropAmount = amount;
                    break;
                }
            }
        }
        for (EOClient client : server.getClients().values()) {
            if (client.state != ClientState.PLAYING || client.character == null)
                continue;
            if (getInt(client.character, "mapId") != map.id)
                continue;
            boolean isKiller = client.id == killerClient.id;
            EoWriter w = new EoWriter();
            w.addByte(isKiller && levelUp ? PacketAction.ACCEPT.asInteger() : PacketAction.SPEC.asInteger());
            w.addByte(PacketFamily.NPC.asInteger());
            w.addShort(killerClient.id);
            w.addChar(getInt(chr, "direction"));
            w.addShort(npc.index);
            w.addShort(dropUID);
            w.addShort(dropID);
            w.addChar(npc.x);
            w.addChar(npc.y);
            w.addInt(dropAmount);
            w.addThree(damage);
            if (isKiller)
                w.addInt(getInt(chr, "exp"));
            if (isKiller && levelUp) {
                w.addChar(getInt(chr, "level"));
                w.addShort(getInt(chr, "statpoints"));
                w.addShort(getInt(chr, "skillpoints"));
                w.addShort(getInt(chr, "maxHp"));
                w.addShort(getInt(chr, "maxTp"));
                w.addShort(0);
            }
            client.send(w);
        }
        if (levelUp) {
            EoWriter lw = new EoWriter();
            lw.addByte(PacketAction.ACCEPT.asInteger());
            lw.addByte(PacketFamily.ITEM.asInteger());
            lw.addShort(killerClient.id);
            for (EOClient c : server.getClients().values()) {
                if (c.id == killerClient.id || c.state != ClientState.PLAYING || c.character == null)
                    continue;
                if (getInt(c.character, "mapId") != map.id)
                    continue;
                c.send(lw);
            }
        }
    }

    private void respawnNpc(MapInstance map, MapInstance.NpcInstance npc) {
        var enfData = server.getGameData().getNpc(npc.id);
        npc.hp = enfData != null ? enfData.getHp() : 10;
        npc.maxHp = npc.hp;
        boolean placed = false;
        for (int i = 0; i < 200; i++) {
            if (i == 0) {
                npc.x = npc.spawnX;
                npc.y = npc.spawnY;
            } else {
                npc.x = npc.spawnX + HashUtil.randInt(-2, 2);
                npc.y = npc.spawnY + HashUtil.randInt(-2, 2);
            }
            if (npc.x >= 0 && npc.y >= 0 && npc.x < map.width && npc.y < map.height) {
                placed = true;
                break;
            }
        }
        if (!placed) {
            npc.x = npc.spawnX;
            npc.y = npc.spawnY;
        }
        npc.direction = HashUtil.randInt(0, 3);
        npc.alive = true;
        for (EOClient client : server.getClients().values()) {
            if (client.state != ClientState.PLAYING || client.character == null)
                continue;
            if (getInt(client.character, "mapId") != map.id)
                continue;
            EoWriter w = new EoWriter();
            w.addByte(PacketAction.REPLY.asInteger());
            w.addByte(PacketFamily.RANGE.asInteger());
            w.addChar(0);
            w.addByte(255);
            w.addChar(npc.index);
            w.addShort(npc.id);
            w.addChar(npc.x);
            w.addChar(npc.y);
            w.addChar(npc.direction);
            client.send(w);
        }
    }

    @SuppressWarnings("unchecked")
    private void trySpeech(MapInstance map, MapInstance.NpcInstance npc) {
        var speechConfig = server.getConfigLoader().getSpeech().get(npc.id);
        if (speechConfig == null)
            return;
        double chance = speechConfig.get("chance") instanceof Number n ? n.doubleValue() : 0;
        if (Math.random() * 100 > chance)
            return;
        List<String> phrases = (List<String>) speechConfig.get("phrases");
        if (phrases == null || phrases.isEmpty())
            return;
        String phrase = phrases.get(HashUtil.randInt(0, phrases.size() - 1));
        for (EOClient client : server.getClients().values()) {
            if (client.state != ClientState.PLAYING || client.character == null)
                continue;
            if (getInt(client.character, "mapId") != map.id)
                continue;
            EoWriter w = new EoWriter();
            w.addByte(0x03);
            w.addByte(0x07);
            w.addChar(npc.index);
            w.addString(phrase);
            client.send(w);
        }
    }

    private static int getInt(Map<String, Object> m, String key) {
        Object v = m.get(key);
        if (v instanceof Number n)
            return n.intValue();
        return 0;
    }
}
