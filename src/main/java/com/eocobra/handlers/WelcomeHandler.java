package com.eocobra.handlers;

import com.eocobra.game.MapInstance;
import com.eocobra.net.*;
import com.eocobra.utils.*;
import dev.cirras.data.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import java.nio.file.*;
import java.util.*;

public final class WelcomeHandler {
    private WelcomeHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.WELCOME, PacketAction.REQUEST, WelcomeHandler::request, "character_menu", 0);
        h.register(PacketFamily.WELCOME, PacketAction.MSG, WelcomeHandler::msg, "logging_in", 0);
        h.register(PacketFamily.WELCOME, PacketAction.AGREE, WelcomeHandler::agree, "logging_in", 0.15);
    }

    @SuppressWarnings("unchecked")
    static Map<String, Object> buildCharacterState(EOClient client, Map<String, Object> charRow) {
        var db = client.getServer().getDb();
        long charId = lng(charRow, "id");
        var inventory = db.getInventory(charId);
        var spells = db.getSpells(charId);
        int[] paperdoll = db.getPaperdoll(charId);
        Map<String, Object> c = new HashMap<>();
        c.put("id", lng(charRow, "id"));
        c.put("name", str(charRow, "name"));
        c.put("level", num(charRow, "level"));
        c.put("exp", num(charRow, "exp"));
        c.put("gender", num(charRow, "gender"));
        c.put("hairstyle", num(charRow, "hairstyle"));
        c.put("haircolor", num(charRow, "haircolor"));
        c.put("race", num(charRow, "race"));
        c.put("admin", num(charRow, "admin"));
        c.put("clas", num(charRow, "class_id"));
        c.put("mapId", num(charRow, "map_id"));
        c.put("x", num(charRow, "x"));
        c.put("y", num(charRow, "y"));
        c.put("direction", num(charRow, "direction"));
        c.put("hp", num(charRow, "hp"));
        c.put("maxHp", num(charRow, "max_hp"));
        c.put("tp", num(charRow, "tp"));
        c.put("maxTp", num(charRow, "max_tp"));
        c.put("maxSp", 0);
        c.put("usage", num(charRow, "usage"));
        c.put("str", num(charRow, "str"));
        c.put("intl", num(charRow, "intl"));
        c.put("wis", num(charRow, "wis"));
        c.put("agi", num(charRow, "agi"));
        c.put("con", num(charRow, "con"));
        c.put("cha", num(charRow, "cha"));
        c.put("statpoints", num(charRow, "statpoints"));
        c.put("skillpoints", num(charRow, "skillpoints"));
        c.put("karma", num(charRow, "karma"));
        c.put("mindam", 1);
        c.put("maxdam", 2);
        c.put("accuracy", 0);
        c.put("evade", 0);
        c.put("armor", 0);
        c.put("sitting", num(charRow, "sitting"));
        c.put("hidden", num(charRow, "hidden") != 0);
        c.put("title", str(charRow, "title"));
        c.put("partner", str(charRow, "partner"));
        c.put("guildName", str(charRow, "guild_name"));
        c.put("guildRank", str(charRow, "guild_rank"));
        c.put("guildTag", str(charRow, "guild_tag"));
        c.put("guildRankNum", num(charRow, "guild_rank_num"));
        c.put("goldbank", num(charRow, "goldbank"));
        c.put("bankmax", num(charRow, "bankmax"));
        c.put("home", str(charRow, "home"));
        c.put("fiance", str(charRow, "fiance"));
        c.put("weight", 0);
        c.put("maxWeight", 70);
        c.put("paperdoll", paperdoll);
        c.put("inventory", inventory);
        c.put("spells", spells);
        c.put("lastTimestamp", 0);
        c.put("warpAnim", -1);
        return c;
    }

    private static void request(EOClient client, EoReader reader) {
        var packet = WelcomeRequestClientPacket.deserialize(reader);
        int charId = packet.getCharacterId();
        @SuppressWarnings("unchecked")
        var playerMap = (Map<String, Object>) client.player;
        if (playerMap == null || !playerMap.containsKey("accountId")) {
            client.close();
            return;
        }
        var db = client.getServer().getDb();
        var charRow = db.getCharacter(charId);
        if (charRow == null || lng(charRow, "account_id") != lng(playerMap, "accountId")) {
            client.close();
            return;
        }
        var chr = buildCharacterState(client, charRow);
        client.character = chr;

        var config = client.getServer().getConfig();
        String pubDir = config.getAsJsonObject("data").get("pubDir").getAsString();
        String mapsDir = config.getAsJsonObject("data").get("mapsDir").getAsString();
        int mapId = num(chr, "mapId");
        byte[] mapBytes = readFileBytes(Path.of(mapsDir, String.format("%05d.emf", mapId)).toAbsolutePath().toString());
        byte[] eifBytes = readFileBytes(Path.of(pubDir, "dat001.eif").toAbsolutePath().toString());
        byte[] enfBytes = readFileBytes(Path.of(pubDir, "dtn001.enf").toAbsolutePath().toString());
        byte[] esfBytes = readFileBytes(Path.of(pubDir, "dsl001.esf").toAbsolutePath().toString());
        byte[] ecfBytes = readFileBytes(Path.of(pubDir, "dat001.ecf").toAbsolutePath().toString());

        EoWriter w = new EoWriter();
        w.addByte(PacketAction.REPLY.asInteger());
        w.addByte(PacketFamily.WELCOME.asInteger());
        w.addShort(1);
        w.addShort(client.id);
        w.addInt(num(chr, "id"));
        w.addShort(mapId);
        addRid(w, mapBytes);
        addThreeSize(w, mapBytes);
        addRid(w, eifBytes);
        addLen(w, eifBytes);
        addRid(w, enfBytes);
        addLen(w, enfBytes);
        addRid(w, esfBytes);
        addLen(w, esfBytes);
        addRid(w, ecfBytes);
        addLen(w, ecfBytes);
        w.addString(str(chr, "name"));
        w.addByte(255);
        w.addString(str(chr, "title"));
        w.addByte(255);
        w.addString(str(chr, "guildName"));
        w.addByte(255);
        w.addString(str(chr, "guildRank"));
        w.addByte(255);
        w.addChar(num(chr, "clas"));
        w.addString(str(chr, "guildTag"));
        w.addChar(num(chr, "admin"));
        w.addChar(num(chr, "level"));
        w.addInt(num(chr, "exp"));
        w.addInt(num(chr, "usage"));
        w.addShort(num(chr, "hp"));
        w.addShort(num(chr, "maxHp"));
        w.addShort(num(chr, "tp"));
        w.addShort(num(chr, "maxTp"));
        w.addShort(0);
        w.addShort(num(chr, "statpoints"));
        w.addShort(num(chr, "skillpoints"));
        w.addShort(num(chr, "karma"));
        w.addShort(num(chr, "mindam"));
        w.addShort(num(chr, "maxdam"));
        w.addShort(num(chr, "accuracy"));
        w.addShort(num(chr, "evade"));
        w.addShort(num(chr, "armor"));
        w.addShort(num(chr, "str"));
        w.addShort(num(chr, "intl"));
        w.addShort(num(chr, "wis"));
        w.addShort(num(chr, "agi"));
        w.addShort(num(chr, "con"));
        w.addShort(num(chr, "cha"));
        int[] pd = (int[]) chr.get("paperdoll");
        for (int slot : pd)
            w.addShort(slot);
        w.addChar(num(chr, "guildRankNum"));
        var charConfig = config.getAsJsonObject("character");
        w.addShort(charConfig != null && charConfig.has("jailMap") ? charConfig.get("jailMap").getAsInt() : 0);
        w.addShort(4);
        w.addChar(24);
        w.addChar(24);
        w.addShort(0);
        w.addShort(0);
        w.addShort(0);
        w.addShort(2);
        w.addChar(num(chr, "usage") == 0 ? 2 : 0);
        w.addByte(255);
        client.send(w);
        Logger.dim("WORLD", str(chr, "name") + " selected (map " + mapId + ")");
    }

    @SuppressWarnings("unchecked")
    private static void msg(EOClient client, EoReader reader) {
        WelcomeMsgClientPacket.deserialize(reader);
        if (client.character == null) {
            client.close();
            return;
        }
        var chr = client.character;
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.REPLY.asInteger());
        w.addByte(PacketFamily.WELCOME.asInteger());
        w.addShort(2);
        w.addByte(255);
        String[] news = { "Welcome to EOCobra!", "A Java EO server emulator.", "Built with eolib-java.",
                "Persistent SQLite database.", "", "", "", "", "" };
        for (String line : news) {
            w.addString(line.isEmpty() ? " " : line);
            w.addByte(255);
        }
        w.addChar(num(chr, "weight"));
        w.addChar(num(chr, "maxWeight"));
        var inventory = (List<Map<String, Object>>) chr.get("inventory");
        if (inventory != null)
            for (var item : inventory) {
                w.addShort(num(item, "item_id"));
                w.addInt(num(item, "amount"));
            }
        w.addByte(255);
        var spells = (List<Map<String, Object>>) chr.get("spells");
        if (spells != null)
            for (var spell : spells) {
                w.addShort(num(spell, "spell_id"));
                w.addShort(num(spell, "level"));
            }
        w.addByte(255);
        List<EOClient> nearby = new ArrayList<>();
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.state == ClientState.PLAYING && oc.character != null
                    && num(oc.character, "mapId") == num(chr, "mapId"))
                nearby.add(oc);
        }
        nearby.add(client);
        w.addChar(nearby.size());
        w.addByte(255);
        for (EOClient nc : nearby) {
            var c = nc.character;
            if (c == null)
                continue;
            writePlayerAppearance(w, nc, c);
        }
        var mapInst = client.getServer().getMapManager().get(num(chr, "mapId"));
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
        // Ground items omitted in welcome for brevity — they'll be seen on range
        // updates
        client.send(w);
        client.state = ClientState.PLAYING;
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (num(oc.character, "mapId") != num(chr, "mapId"))
                continue;
            EoWriter aw = new EoWriter();
            aw.addByte(PacketAction.AGREE.asInteger());
            aw.addByte(PacketFamily.PLAYERS.asInteger());
            writePlayerAppearance(aw, client, chr);
            oc.send(aw);
        }
        Logger.ok("WORLD", str(chr, "name") + " entered the world at (" + num(chr, "x") + "," + num(chr, "y")
                + ") on map " + num(chr, "mapId"));
    }

    private static void agree(EOClient client, EoReader reader) {
        var packet = WelcomeAgreeClientPacket.deserialize(reader);
        if (packet.getSessionId() != client.id) {
            client.close();
            return;
        }
        var config = client.getServer().getConfig();
        String pubDir = config.getAsJsonObject("data").get("pubDir").getAsString();
        String mapsDir = config.getAsJsonObject("data").get("mapsDir").getAsString();
        int fileType = packet.getFileType().asInteger();
        int fileId = 0;
        // Try to get fileId from fileTypeData if available (maps need it)
        try {
            fileId = packet.getFileTypeData() instanceof WelcomeAgreeClientPacket.FileTypeDataEmf d ? d.getFileId() : 0;
        } catch (Exception e) {
        }
        String filePath;
        int initReplyCode;
        boolean isMap = false;
        switch (fileType) {
            case 3 -> {
                filePath = Path.of(mapsDir, String.format("%05d.emf", fileId)).toAbsolutePath().toString();
                initReplyCode = 4;
                isMap = true;
            }
            case 4 -> {
                filePath = Path.of(pubDir, "dat001.eif").toAbsolutePath().toString();
                initReplyCode = 5;
            }
            case 5 -> {
                filePath = Path.of(pubDir, "dtn001.enf").toAbsolutePath().toString();
                initReplyCode = 6;
            }
            case 6 -> {
                filePath = Path.of(pubDir, "dsl001.esf").toAbsolutePath().toString();
                initReplyCode = 7;
            }
            case 8 -> {
                filePath = Path.of(pubDir, "dat001.ecf").toAbsolutePath().toString();
                initReplyCode = 11;
            }
            default -> {
                Logger.warn("DATA", "Client #" + client.id + " requested unknown file type " + fileType);
                return;
            }
        }
        byte[] fileData = readFileBytes(filePath);
        if (fileData == null) {
            Logger.error("DATA", "Failed to read file: " + filePath);
            return;
        }
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.INIT.asInteger());
        w.addByte(PacketFamily.INIT.asInteger());
        w.addChar(initReplyCode);
        if (!isMap)
            w.addChar(1);
        for (byte b : fileData)
            w.addByte(b & 0xFF);
        client.send(w);
        Logger.dim("DATA", "Sent file (" + fileData.length + " bytes) to client #" + client.id);
    }

    static void writePlayerAppearance(EoWriter w, EOClient nc, Map<String, Object> c) {
        w.addString(str(c, "name"));
        w.addByte(255);
        w.addShort(nc.id);
        w.addShort(num(c, "mapId"));
        w.addShort(num(c, "x"));
        w.addShort(num(c, "y"));
        w.addChar(num(c, "direction"));
        w.addChar(6);
        w.addString(str(c, "guildTag"));
        w.addChar(num(c, "level"));
        w.addChar(num(c, "gender"));
        w.addChar(num(c, "hairstyle"));
        w.addChar(num(c, "haircolor"));
        w.addChar(num(c, "race"));
        w.addShort(num(c, "maxHp"));
        w.addShort(num(c, "hp"));
        w.addShort(num(c, "maxTp"));
        w.addShort(num(c, "tp"));
        for (int i = 0; i < 9; i++)
            w.addShort(0);
        w.addChar(num(c, "sitting"));
        w.addChar(c.get("hidden") instanceof Boolean b && b ? 1 : num(c, "hidden"));
        w.addByte(255);
    }

    static byte[] readFileBytes(String path) {
        try {
            return java.nio.file.Files.readAllBytes(Path.of(path));
        } catch (Exception e) {
            return null;
        }
    }

    static void addRid(EoWriter w, byte[] data) {
        if (data != null && data.length >= 7) {
            w.addByte(data[3] & 0xFF);
            w.addByte(data[4] & 0xFF);
            w.addByte(data[5] & 0xFF);
            w.addByte(data[6] & 0xFF);
        } else {
            w.addByte(0);
            w.addByte(0);
            w.addByte(0);
            w.addByte(0);
        }
    }

    static void addLen(EoWriter w, byte[] data) {
        if (data != null && data.length >= 9) {
            w.addByte(data[7] & 0xFF);
            w.addByte(data[8] & 0xFF);
        } else {
            w.addByte(0);
            w.addByte(0);
        }
    }

    static void addThreeSize(EoWriter w, byte[] data) {
        w.addThree(data != null ? data.length : 0);
    }

    static int num(Map<String, Object> m, String k) {
        Object v = m.get(k);
        return v instanceof Number n ? n.intValue() : 0;
    }

    static long lng(Map<String, Object> m, String k) {
        Object v = m.get(k);
        return v instanceof Number n ? n.longValue() : 0;
    }

    static String str(Map<String, Object> m, String k) {
        Object v = m.get(k);
        return v != null ? v.toString() : "";
    }
}
