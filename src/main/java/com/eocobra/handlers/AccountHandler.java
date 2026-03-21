package com.eocobra.handlers;

import com.eocobra.net.*;
import com.eocobra.utils.*;
import dev.cirras.data.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import java.util.*;

public final class AccountHandler {
    private AccountHandler() {
    }

    static final int ACCOUNT_EXISTS = 1, ACCOUNT_NOT_APPROVED = 2, ACCOUNT_CREATED = 3, ACCOUNT_CHANGE_FAILED = 5,
            ACCOUNT_CHANGED = 6;

    public static void register(PacketHandler h) {
        h.register(PacketFamily.ACCOUNT, PacketAction.REQUEST, AccountHandler::request, "menu", 0.5);
        h.register(PacketFamily.ACCOUNT, PacketAction.CREATE, AccountHandler::create, "menu", 1.0);
        h.register(PacketFamily.ACCOUNT, PacketAction.AGREE, AccountHandler::agree, "character_menu", 1.0);
    }

    static boolean isValidName(String name) {
        return name.matches("^[a-z][a-z0-9]{3,15}$");
    }

    private static void request(EOClient client, EoReader reader) {
        var packet = AccountRequestClientPacket.deserialize(reader);
        String username = packet.getUsername().toLowerCase();
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.REPLY.asInteger());
        w.addByte(PacketFamily.ACCOUNT.asInteger());
        if (!isValidName(username)) {
            w.addShort(ACCOUNT_NOT_APPROVED);
            w.addString("NO");
        } else if (client.getServer().getDb().accountExists(username)) {
            w.addShort(ACCOUNT_EXISTS);
            w.addString("NO");
        } else {
            if (client.getSeqStart() > 240)
                client.accountReplyNewSequence();
            client.createId = HashUtil.randInt(1, 65000);
            w.addShort(client.createId);
            w.addChar(client.getSeqStart());
            w.addString("OK");
        }
        client.send(w);
    }

    private static void create(EOClient client, EoReader reader) {
        var packet = AccountCreateClientPacket.deserialize(reader);
        if (packet.getSessionId() != client.createId) {
            client.close();
            return;
        }
        String username = packet.getUsername().toLowerCase();
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.REPLY.asInteger());
        w.addByte(PacketFamily.ACCOUNT.asInteger());
        var db = client.getServer().getDb();
        if (db.accountExists(username)) {
            w.addShort(ACCOUNT_EXISTS);
            w.addString("NO");
        } else if (!isValidName(username)) {
            w.addShort(ACCOUNT_NOT_APPROVED);
            w.addString("NO");
        } else {
            String salt = "eocobra";
            String hashedPass = HashUtil.hashPassword(salt, username, packet.getPassword());
            db.createAccount(username, hashedPass, salt, packet.getFullName(), packet.getLocation(), packet.getEmail(),
                    packet.getComputer(), packet.getHdid());
            w.addShort(ACCOUNT_CREATED);
            w.addString("OK");
            Logger.log("AUTH", "Account created: " + username);
        }
        client.send(w);
        client.createId = 0;
    }

    private static void agree(EOClient client, EoReader reader) {
        var packet = AccountAgreeClientPacket.deserialize(reader);
        String username = packet.getUsername().toLowerCase();
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.REPLY.asInteger());
        w.addByte(PacketFamily.ACCOUNT.asInteger());
        var db = client.getServer().getDb();
        var account = db.getAccount(username);
        if (account == null || !HashUtil.checkPassword(String.valueOf(account.get("salt")), username,
                packet.getOldPassword(), String.valueOf(account.get("password")))) {
            w.addShort(ACCOUNT_CHANGE_FAILED);
            w.addString("NO");
        } else {
            String newHash = HashUtil.hashPassword(String.valueOf(account.get("salt")), username,
                    packet.getNewPassword());
            db.updatePassword(username, newHash);
            w.addShort(ACCOUNT_CHANGED);
            w.addString("OK");
            Logger.dim("AUTH", "Password changed: " + username);
        }
        client.send(w);
    }
}
