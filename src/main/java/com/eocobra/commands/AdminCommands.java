package com.eocobra.commands;

import com.eocobra.game.MapInstance;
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
 * Admin command dispatcher.
 * Admin levels: 0=Player, 1=Light Guide, 2=Guardian, 3=GM, 4=HGM
 */
public class AdminCommands {
    private final EOServer server;

    public AdminCommands(EOServer server) {
        this.server = server;
    }

    public boolean handle(EOClient client, String message) {
        if (!message.startsWith("$") || client.character == null)
            return false;
        String[] parts = message.substring(1).trim().split("\\s+");
        String command = parts.length > 0 ? parts[0].toLowerCase() : "";
        String[] args = parts.length > 1 ? Arrays.copyOfRange(parts, 1, parts.length) : new String[0];
        if (command.isEmpty())
            return false;
        int adminLevel = getInt(client.character, "admin");
        if (!server.getConfigLoader().canUseCommand(command, adminLevel)) {
            serverMsg(client, "You do not have permission to use this command.");
            return true;
        }
        return switch (command) {
            case "info" -> cmdInfo(client, args);
            case "uptime" -> cmdUptime(client);
            case "kick" -> cmdKick(client, args, false);
            case "skick" -> cmdKick(client, args, true);
            case "warp" -> cmdWarp(client, args);
            case "warptome" -> cmdWarpToMe(client, args);
            case "warpmeto" -> cmdWarpMeTo(client, args);
            case "sitem" -> cmdSItem(client, args);
            case "ditem" -> cmdDItem(client, args);
            case "snpc" -> cmdSNpc(client, args);
            case "dnpc" -> cmdDNpc(client, args);
            case "setlevel" -> cmdSetStat(client, args, "level");
            case "setexp" -> cmdSetStat(client, args, "exp");
            case "setstr" -> cmdSetStat(client, args, "str");
            case "setint" -> cmdSetStat(client, args, "intl");
            case "setwis" -> cmdSetStat(client, args, "wis");
            case "setagi" -> cmdSetStat(client, args, "agi");
            case "setcon" -> cmdSetStat(client, args, "con");
            case "setcha" -> cmdSetStat(client, args, "cha");
            case "setstatpoints" -> cmdSetStat(client, args, "statpoints");
            case "setskillpoints" -> cmdSetStat(client, args, "skillpoints");
            case "setadmin" -> cmdSetAdmin(client, args);
            case "setclass" -> cmdSetStat(client, args, "clas");
            case "setkarma" -> cmdSetStat(client, args, "karma");
            case "shutdown" -> cmdShutdown(client);
            case "rehash" -> cmdRehash(client);
            case "quake" -> cmdQuake(client, args);
            default -> {
                serverMsg(client, "Unknown command: " + command);
                yield true;
            }
        };
    }

    public void serverMsg(EOClient client, String message) {
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.SERVER.asInteger());
        w.addByte(PacketFamily.TALK.asInteger());
        w.addString(message);
        client.send(w);
    }

    private EOClient findPlayer(String name) {
        String lower = name.toLowerCase();
        for (EOClient c : server.getClients().values()) {
            if (c.state == ClientState.PLAYING && c.character != null
                    && lower.equals(String.valueOf(c.character.get("name")).toLowerCase()))
                return c;
        }
        return null;
    }

    private boolean cmdInfo(EOClient client, String[] args) {
        if (args.length < 1) {
            serverMsg(client, "Usage: $info <character>");
            return true;
        }
        EOClient target = findPlayer(args[0]);
        if (target == null || target.character == null) {
            serverMsg(client, "Character not found.");
            return true;
        }
        var c = target.character;
        serverMsg(client, String.format("[%s] Level: %d, Exp: %d, Admin: %d, Map: %d (%d,%d), HP: %d/%d, TP: %d/%d",
                c.get("name"), getInt(c, "level"), getInt(c, "exp"), getInt(c, "admin"), getInt(c, "mapId"),
                getInt(c, "x"), getInt(c, "y"), getInt(c, "hp"), getInt(c, "maxHp"), getInt(c, "tp"),
                getInt(c, "maxTp")));
        serverMsg(client, String.format("Stats — STR:%d INT:%d WIS:%d AGI:%d CON:%d CHA:%d StatPts:%d SkillPts:%d",
                getInt(c, "str"), getInt(c, "intl"), getInt(c, "wis"), getInt(c, "agi"), getInt(c, "con"),
                getInt(c, "cha"), getInt(c, "statpoints"), getInt(c, "skillpoints")));
        return true;
    }

    private boolean cmdUptime(EOClient client) {
        long uptimeMs = System.currentTimeMillis() - server.getStartTime();
        long hours = uptimeMs / 3600000;
        long minutes = (uptimeMs % 3600000) / 60000;
        long seconds = (uptimeMs % 60000) / 1000;
        serverMsg(client, String.format("Server uptime: %dh %dm %ds", hours, minutes, seconds));
        return true;
    }

    private boolean cmdKick(EOClient client, String[] args, boolean silent) {
        if (args.length < 1) {
            serverMsg(client, "Usage: $kick <character>");
            return true;
        }
        EOClient target = findPlayer(args[0]);
        if (target == null) {
            serverMsg(client, "Character not found.");
            return true;
        }
        if (!silent)
            serverMsg(target, "You have been disconnected by an admin.");
        Logger.log("ADMIN", getStr(client.character, "name") + " kicked " + getStr(target.character, "name")
                + (silent ? " (silent)" : ""));
        target.close();
        serverMsg(client, args[0] + " has been kicked.");
        return true;
    }

    private boolean cmdWarp(EOClient client, String[] args) {
        if (args.length < 3) {
            serverMsg(client, "Usage: $warp <map> <x> <y>");
            return true;
        }
        try {
            int mapId = Integer.parseInt(args[0]), x = Integer.parseInt(args[1]), y = Integer.parseInt(args[2]);
            client.character.put("mapId", mapId);
            client.character.put("x", x);
            client.character.put("y", y);
            sendWarp(client, mapId, x, y);
            Logger.log("ADMIN",
                    getStr(client.character, "name") + " warped to map " + mapId + " (" + x + "," + y + ")");
        } catch (NumberFormatException e) {
            serverMsg(client, "Invalid arguments.");
        }
        return true;
    }

    private boolean cmdWarpToMe(EOClient client, String[] args) {
        if (args.length < 1) {
            serverMsg(client, "Usage: $warptome <character>");
            return true;
        }
        EOClient target = findPlayer(args[0]);
        if (target == null) {
            serverMsg(client, "Character not found.");
            return true;
        }
        int mapId = getInt(client.character, "mapId"), x = getInt(client.character, "x"),
                y = getInt(client.character, "y");
        target.character.put("mapId", mapId);
        target.character.put("x", x);
        target.character.put("y", y);
        sendWarp(target, mapId, x, y);
        serverMsg(client, "Warped " + args[0] + " to your position.");
        return true;
    }

    private boolean cmdWarpMeTo(EOClient client, String[] args) {
        if (args.length < 1) {
            serverMsg(client, "Usage: $warpmeto <character>");
            return true;
        }
        EOClient target = findPlayer(args[0]);
        if (target == null) {
            serverMsg(client, "Character not found.");
            return true;
        }
        int mapId = getInt(target.character, "mapId"), x = getInt(target.character, "x"),
                y = getInt(target.character, "y");
        client.character.put("mapId", mapId);
        client.character.put("x", x);
        client.character.put("y", y);
        sendWarp(client, mapId, x, y);
        serverMsg(client, "Warped to " + args[0] + "'s position.");
        return true;
    }

    @SuppressWarnings("unchecked")
    private boolean cmdSItem(EOClient client, String[] args) {
        if (args.length < 1) {
            serverMsg(client, "Usage: $sitem <id> [amount]");
            return true;
        }
        try {
            int itemId = Integer.parseInt(args[0]);
            int amount = args.length > 1 ? Math.max(1, Integer.parseInt(args[1])) : 1;
            var chr = client.character;
            List<Map<String, Object>> inventory = (List<Map<String, Object>>) chr.get("inventory");
            if (inventory == null) {
                inventory = new ArrayList<>();
                chr.put("inventory", inventory);
            }
            Map<String, Object> existing = null;
            for (var item : inventory)
                if (getInt(item, "item_id") == itemId) {
                    existing = item;
                    break;
                }
            if (existing != null) {
                existing.put("amount", getInt(existing, "amount") + amount);
            } else {
                Map<String, Object> newItem = new HashMap<>();
                newItem.put("item_id", itemId);
                newItem.put("amount", amount);
                inventory.add(newItem);
            }
            int totalAmount = existing != null ? getInt(existing, "amount") : amount;
            server.getDb().setInventoryItem(getLong(chr, "id"), itemId, totalAmount);
            EoWriter w = new EoWriter();
            w.addByte(PacketAction.GET.asInteger());
            w.addByte(PacketFamily.ITEM.asInteger());
            w.addShort(0);
            w.addShort(itemId);
            w.addThree(amount);
            w.addChar(getInt(chr, "weight"));
            w.addChar(getInt(chr, "maxWeight"));
            client.send(w);
            serverMsg(client, "Spawned " + amount + "x item " + itemId + ".");
        } catch (NumberFormatException e) {
            serverMsg(client, "Invalid item ID.");
        }
        return true;
    }

    private boolean cmdDItem(EOClient client, String[] args) {
        if (args.length < 1) {
            serverMsg(client, "Usage: $ditem <id> [amount [x y]]");
            return true;
        }
        try {
            int itemId = Integer.parseInt(args[0]);
            int amount = args.length > 1 ? Math.max(1, Integer.parseInt(args[1])) : 1;
            int x = args.length >= 4 ? Integer.parseInt(args[2]) : getInt(client.character, "x");
            int y = args.length >= 4 ? Integer.parseInt(args[3]) : getInt(client.character, "y");
            MapInstance map = server.getMapManager().get(getInt(client.character, "mapId"));
            if (map != null)
                map.addGroundItem(itemId, amount, x, y, client.id);
            serverMsg(client, "Dropped " + amount + "x item " + itemId + " at (" + x + "," + y + ").");
        } catch (NumberFormatException e) {
            serverMsg(client, "Invalid arguments.");
        }
        return true;
    }

    private boolean cmdSNpc(EOClient client, String[] args) {
        if (args.length < 1) {
            serverMsg(client, "Usage: $snpc <id> [amount]");
            return true;
        }
        try {
            int npcId = Integer.parseInt(args[0]);
            int amount = args.length > 1 ? Math.max(1, Integer.parseInt(args[1])) : 1;
            MapInstance map = server.getMapManager().get(getInt(client.character, "mapId"));
            if (map == null)
                return true;
            var enfData = server.getGameData().getNpc(npcId);
            if (enfData == null) {
                serverMsg(client, "NPC " + npcId + " not found.");
                return true;
            }
            int cx = getInt(client.character, "x"), cy = getInt(client.character, "y");
            for (int i = 0; i < amount; i++) {
                int idx = map.getNpcs().size();
                var npc = new MapInstance.NpcInstance(idx, npcId, cx, cy, 7, 30);
                npc.hp = enfData.getHp();
                npc.maxHp = enfData.getHp();
                npc.direction = HashUtil.randInt(0, 3);
                map.getNpcs().add(npc);
                for (EOClient c : server.getClients().values()) {
                    if (c.state != ClientState.PLAYING || c.character == null)
                        continue;
                    if (getInt(c.character, "mapId") != map.id)
                        continue;
                    EoWriter w = new EoWriter();
                    w.addByte(PacketAction.REPLY.asInteger());
                    w.addByte(PacketFamily.RANGE.asInteger());
                    w.addChar(0);
                    w.addByte(255);
                    w.addChar(idx);
                    w.addShort(npcId);
                    w.addChar(cx);
                    w.addChar(cy);
                    w.addChar(0);
                    c.send(w);
                }
            }
            serverMsg(client, "Spawned " + amount + "x NPC " + npcId + ".");
        } catch (NumberFormatException e) {
            serverMsg(client, "Invalid NPC ID.");
        }
        return true;
    }

    private boolean cmdDNpc(EOClient client, String[] args) {
        MapInstance map = server.getMapManager().get(getInt(client.character, "mapId"));
        if (map == null)
            return true;
        int killed = 0;
        for (var npc : map.getNpcs()) {
            if (!npc.alive)
                continue;
            npc.alive = false;
            npc.hp = 0;
            npc.respawnCounter = npc.respawnTime > 0 ? npc.respawnTime : 30;
            killed++;
            for (EOClient c : server.getClients().values()) {
                if (c.state != ClientState.PLAYING || c.character == null)
                    continue;
                if (getInt(c.character, "mapId") != map.id)
                    continue;
                EoWriter w = new EoWriter();
                w.addByte(PacketAction.SPEC.asInteger());
                w.addByte(PacketFamily.NPC.asInteger());
                w.addShort(client.id);
                w.addChar(getInt(client.character, "direction"));
                w.addShort(npc.index);
                w.addShort(0);
                w.addShort(0);
                w.addChar(npc.x);
                w.addChar(npc.y);
                w.addInt(0);
                w.addThree(0);
                c.send(w);
            }
        }
        serverMsg(client, "Killed " + killed + " NPCs on the map.");
        return true;
    }

    private boolean cmdSetStat(EOClient client, String[] args, String stat) {
        if (args.length < 2) {
            serverMsg(client, "Usage: $set" + stat + " <character> <value>");
            return true;
        }
        EOClient target = findPlayer(args[0]);
        if (target == null) {
            serverMsg(client, "Character not found.");
            return true;
        }
        try {
            int value = Integer.parseInt(args[1]);
            target.character.put(stat, value);
            EoWriter w = new EoWriter();
            w.addByte(PacketAction.REPLY.asInteger());
            w.addByte(PacketFamily.RECOVER.asInteger());
            w.addInt(getInt(target.character, "exp"));
            w.addShort(getInt(target.character, "karma"));
            w.addChar(getInt(target.character, "level"));
            w.addShort(getInt(target.character, "statpoints"));
            w.addShort(getInt(target.character, "skillpoints"));
            w.addShort(getInt(target.character, "maxHp"));
            w.addShort(getInt(target.character, "maxTp"));
            w.addShort(0);
            target.send(w);
            serverMsg(client, "Set " + args[0] + "'s " + stat + " to " + value + ".");
        } catch (NumberFormatException e) {
            serverMsg(client, "Invalid value.");
        }
        return true;
    }

    private boolean cmdSetAdmin(EOClient client, String[] args) {
        if (args.length < 2) {
            serverMsg(client, "Usage: $setadmin <character> <level>");
            return true;
        }
        EOClient target = findPlayer(args[0]);
        if (target == null) {
            serverMsg(client, "Character not found.");
            return true;
        }
        try {
            int value = Integer.parseInt(args[1]);
            if (value < 0 || value > 4) {
                serverMsg(client, "Admin level must be 0-4.");
                return true;
            }
            target.character.put("admin", value);
            server.getDb().setCharacterAdmin(getLong(target.character, "id"), value);
            serverMsg(client, "Set " + args[0] + "'s admin level to " + value + ".");
        } catch (NumberFormatException e) {
            serverMsg(client, "Invalid value.");
        }
        return true;
    }

    private boolean cmdShutdown(EOClient client) {
        serverMsg(client, "Server shutting down...");
        Logger.log("ADMIN", getStr(client.character, "name") + " initiated server shutdown");
        for (EOClient c : server.getClients().values()) {
            if (c.state == ClientState.PLAYING)
                serverMsg(c, "Server is shutting down.");
        }
        new Thread(() -> {
            try {
                Thread.sleep(2000);
            } catch (InterruptedException ignored) {
            }
            server.shutdown();
        }).start();
        return true;
    }

    private boolean cmdRehash(EOClient client) {
        server.getConfigLoader().loadAll();
        serverMsg(client, "Configuration reloaded.");
        Logger.log("ADMIN", getStr(client.character, "name") + " reloaded configuration");
        return true;
    }

    private boolean cmdQuake(EOClient client, String[] args) {
        int strength = Math.min(8, Math.max(1, args.length > 0 ? Integer.parseInt(args[0]) : 5));
        for (EOClient c : server.getClients().values()) {
            if (c.state != ClientState.PLAYING || c.character == null)
                continue;
            if (getInt(c.character, "mapId") != getInt(client.character, "mapId"))
                continue;
            EoWriter w = new EoWriter();
            w.addByte(PacketAction.PLAYER.asInteger());
            w.addByte(PacketFamily.EFFECT.asInteger());
            w.addChar(strength);
            c.send(w);
        }
        serverMsg(client, "Earthquake! (strength: " + strength + ")");
        return true;
    }

    private void sendWarp(EOClient client, int mapId, int x, int y) {
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.REQUEST.asInteger());
        w.addByte(PacketFamily.WARP.asInteger());
        w.addShort(mapId);
        w.addChar(x);
        w.addChar(y);
        client.send(w);
    }

    private static int getInt(Map<String, Object> m, String key) {
        Object v = m.get(key);
        if (v instanceof Number n)
            return n.intValue();
        return 0;
    }

    private static long getLong(Map<String, Object> m, String key) {
        Object v = m.get(key);
        if (v instanceof Number n)
            return n.longValue();
        return 0;
    }

    private static String getStr(Map<String, Object> m, String key) {
        Object v = m.get(key);
        return v != null ? v.toString() : "";
    }
}
