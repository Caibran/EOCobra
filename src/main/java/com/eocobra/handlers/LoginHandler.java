package com.eocobra.handlers;

import com.eocobra.net.*;
import com.eocobra.utils.*;
import dev.cirras.data.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import java.util.*;

public final class LoginHandler {
    private LoginHandler() {
    }

    static final int LOGIN_WRONG_USER = 1, LOGIN_WRONG_USERPASS = 2, LOGIN_OK = 3, LOGIN_BANNED = 4, LOGIN_LOGGEDIN = 5;

    public static void register(PacketHandler h) {
        h.register(PacketFamily.LOGIN, PacketAction.REQUEST, LoginHandler::request, "menu", 1.0);
    }

    public static void writeCharacterListEntry(EoWriter w, Map<String, Object> c) {
        w.addString(str(c, "name"));
        w.addByte(255);
        w.addInt(num(c, "id"));
        w.addChar(num(c, "level"));
        w.addChar(num(c, "gender"));
        w.addChar(num(c, "hairstyle"));
        w.addChar(num(c, "haircolor"));
        w.addChar(num(c, "race"));
        w.addChar(num(c, "admin"));
        for (int i = 0; i < 5; i++)
            w.addShort(0);
        w.addByte(255);
    }

    private static void request(EOClient client, EoReader reader) {
        var packet = LoginRequestClientPacket.deserialize(reader);
        String username = packet.getUsername().toLowerCase();
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.REPLY.asInteger());
        w.addByte(PacketFamily.LOGIN.asInteger());
        var db = client.getServer().getDb();
        var account = db.getAccount(username);
        if (account == null) {
            w.addShort(LOGIN_WRONG_USER);
            w.addString("NO");
            client.send(w);
            return;
        }
        if (!HashUtil.checkPassword(str(account, "salt"), username, packet.getPassword(), str(account, "password"))) {
            w.addShort(LOGIN_WRONG_USERPASS);
            w.addString("NO");
            client.send(w);
            return;
        }
        long accountId = lng(account, "id");
        for (EOClient other : client.getServer().getClients().values()) {
            if (other.id != client.id && other.player != null) {
                @SuppressWarnings("unchecked")
                var p = (Map<String, Object>) other.player;
                if (lng(p, "accountId") == accountId) {
                    w.addShort(LOGIN_LOGGEDIN);
                    w.addString("NO");
                    client.send(w);
                    return;
                }
            }
        }
        var characters = db.getCharactersByAccount(accountId);
        w.addShort(LOGIN_OK);
        w.addChar(characters.size());
        w.addByte(2);
        w.addByte(255);
        for (var c : characters)
            writeCharacterListEntry(w, c);
        client.send(w);
        db.updateLastLogin(username);
        client.state = ClientState.LOGGED_IN;
        client.player = new HashMap<>(Map.of("accountId", accountId, "username", username));
        Logger.log("AUTH", username + " logged in with " + characters.size() + " character(s)");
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
