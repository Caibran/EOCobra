package com.eocobra.handlers;

import com.eocobra.net.*;
import com.eocobra.utils.*;
import dev.cirras.data.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import java.util.*;
import static com.eocobra.handlers.LoginHandler.writeCharacterListEntry;
import static com.eocobra.utils.CharacterUtils.*;

public final class CharacterHandler {
    private CharacterHandler() {
    }

    static final int CHAR_EXISTS = 1, CHAR_FULL = 2, CHAR_NOT_APPROVED = 4, CHAR_OK = 5, CHAR_DELETED = 6;

    public static void register(PacketHandler h) {
        h.register(PacketFamily.CHARACTER, PacketAction.REQUEST, CharacterHandler::request, "character_menu", 0);
        h.register(PacketFamily.CHARACTER, PacketAction.CREATE, CharacterHandler::create, "character_menu", 1.0);
        h.register(PacketFamily.CHARACTER, PacketAction.TAKE, CharacterHandler::take, "character_menu", 0);
        h.register(PacketFamily.CHARACTER, PacketAction.REMOVE, CharacterHandler::remove, "character_menu", 1.0);
    }

    static boolean isValidCharName(String n) {
        return n.matches("^[a-z]{4,12}$");
    }

    private static void request(EOClient client, EoReader reader) {
        CharacterRequestClientPacket.deserialize(reader);
        client.charOpId = HashUtil.randInt(1, 65000);
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.REPLY.asInteger());
        w.addByte(PacketFamily.CHARACTER.asInteger());
        w.addShort(client.charOpId);
        w.addString("OK");
        client.send(w);
    }

    @SuppressWarnings("unchecked")
    private static void create(EOClient client, EoReader reader) {
        var packet = CharacterCreateClientPacket.deserialize(reader);
        if (packet.getSessionId() != client.charOpId) {
            client.close();
            return;
        }
        String name = packet.getName().toLowerCase();
        var playerMap = (Map<String, Object>) client.player;
        if (playerMap == null) {
            client.close();
            return;
        }
        long accountId = l(playerMap, "accountId");
        var db = client.getServer().getDb();
        var config = client.getServer().getConfig();
        var characters = db.getCharactersByAccount(accountId);
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.REPLY.asInteger());
        w.addByte(PacketFamily.CHARACTER.asInteger());
        var limitsConfig = config.getAsJsonObject("limits");
        int maxChars = limitsConfig != null && limitsConfig.has("maxCharacters")
                ? limitsConfig.get("maxCharacters").getAsInt()
                : 3;
        if (characters.size() >= maxChars) {
            w.addShort(CHAR_FULL);
        } else if (!isValidCharName(name)) {
            w.addShort(CHAR_NOT_APPROVED);
        } else if (db.characterExists(name)) {
            w.addShort(CHAR_EXISTS);
        } else {
            var charConfig = config.getAsJsonObject("character");
            int defaultMap = charConfig != null ? charConfig.get("defaultMap").getAsInt() : 192;
            int defaultX = charConfig != null ? charConfig.get("defaultX").getAsInt() : 7;
            int defaultY = charConfig != null ? charConfig.get("defaultY").getAsInt() : 6;
            db.createCharacter(accountId, name, packet.getGender().asInteger() & 1, packet.getHairStyle(),
                    packet.getHairColor(), packet.getSkin(), defaultMap, defaultX, defaultY);
            var adminConfig = client.getServer().getConfigLoader().getAdmin();
            if (adminConfig.get("firstCharacterAdmin") instanceof Boolean b && b && db.getAdminCount() == 0) {
                var newChars = db.getCharactersByAccount(accountId);
                for (var nc : newChars) {
                    if (name.equals(s(nc, "name"))) {
                        db.setCharacterAdmin(l(nc, "id"), 4);
                        Logger.log("ADMIN", name + " has been given HGM admin status!");
                        break;
                    }
                }
            }
            Logger.log("WORLD", "Character created: " + name);
            var updated = db.getCharactersByAccount(accountId);
            w.addShort(CHAR_OK);
            w.addChar(updated.size());
            w.addByte(1);
            w.addByte(255);
            for (var c : updated)
                writeCharacterListEntry(w, c);
        }
        client.send(w);
        client.charOpId = 0;
    }

    @SuppressWarnings("unchecked")
    private static void take(EOClient client, EoReader reader) {
        var packet = CharacterTakeClientPacket.deserialize(reader);
        var playerMap = (Map<String, Object>) client.player;
        if (playerMap == null) {
            client.close();
            return;
        }
        var db = client.getServer().getDb();
        var chr = db.getCharacter(packet.getCharacterId());
        if (chr == null || l(chr, "account_id") != l(playerMap, "accountId")) {
            client.close();
            return;
        }
        client.charOpId = HashUtil.randInt(1, 65000);
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.PLAYER.asInteger());
        w.addByte(PacketFamily.CHARACTER.asInteger());
        w.addShort(client.charOpId);
        w.addInt(packet.getCharacterId());
        client.send(w);
    }

    @SuppressWarnings("unchecked")
    private static void remove(EOClient client, EoReader reader) {
        var packet = CharacterRemoveClientPacket.deserialize(reader);
        if (packet.getSessionId() != client.charOpId) {
            client.close();
            return;
        }
        var playerMap = (Map<String, Object>) client.player;
        if (playerMap == null) {
            client.close();
            return;
        }
        long accountId = l(playerMap, "accountId");
        var db = client.getServer().getDb();
        var chr = db.getCharacter(packet.getCharacterId());
        if (chr == null || l(chr, "account_id") != accountId) {
            client.close();
            return;
        }
        db.deleteCharacter(packet.getCharacterId(), accountId);
        Logger.log("WORLD", "Character deleted: " + s(chr, "name"));
        var characters = db.getCharactersByAccount(accountId);
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.REPLY.asInteger());
        w.addByte(PacketFamily.CHARACTER.asInteger());
        w.addShort(CHAR_DELETED);
        w.addChar(characters.size());
        w.addByte(1);
        w.addByte(255);
        for (var c : characters)
            writeCharacterListEntry(w, c);
        client.send(w);
        client.charOpId = 0;
    }
}
