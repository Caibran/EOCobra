package com.eocobra.handlers;

import com.eocobra.commands.AdminCommands;
import com.eocobra.net.*;
import com.eocobra.utils.*;
import dev.cirras.data.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import java.util.*;

public final class TalkHandler {
    private TalkHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.TALK, PacketAction.REPORT, TalkHandler::report, "playing", 0.25);
        h.register(PacketFamily.TALK, PacketAction.TELL, TalkHandler::tell, "playing", 0.3);
        h.register(PacketFamily.TALK, PacketAction.REQUEST, TalkHandler::request, "playing", 0.3);
        h.register(PacketFamily.TALK, PacketAction.OPEN, TalkHandler::open, "playing", 0.3);
        h.register(PacketFamily.TALK, PacketAction.MSG, TalkHandler::msg, "playing", 0.3);
        h.register(PacketFamily.TALK, PacketAction.ADMIN, TalkHandler::admin, "playing", 0.3);
    }

    // Report = public talk
    @SuppressWarnings("unchecked")
    private static void report(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = TalkReportClientPacket.deserialize(reader);
        String message = packet.getMessage();
        var chr = client.character;
        if (message.startsWith("$")) {
            var adminCmds = client.getServer().getAdminCommands();
            if (adminCmds != null && adminCmds.handle(client, message))
                return;
        }
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "mapId") != n(chr, "mapId"))
                continue;
            EoWriter w = new EoWriter();
            w.addByte(PacketAction.PLAYER.asInteger());
            w.addByte(PacketFamily.TALK.asInteger());
            w.addShort(client.id);
            w.addString(message);
            oc.send(w);
        }
    }

    // Tell = private message
    private static void tell(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = TalkTellClientPacket.deserialize(reader);
        String targetName = packet.getName().toLowerCase();
        String message = packet.getMessage();
        EOClient target = null;
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.state == ClientState.PLAYING && oc.character != null
                    && targetName.equals(s(oc.character, "name").toLowerCase())) {
                target = oc;
                break;
            }
        }
        if (target == null) {
            EoWriter w = new EoWriter();
            w.addByte(PacketAction.REPLY.asInteger());
            w.addByte(PacketFamily.TALK.asInteger());
            w.addShort(1);
            w.addString(targetName);
            client.send(w);
            return;
        }
        EoWriter tw = new EoWriter();
        tw.addByte(PacketAction.TELL.asInteger());
        tw.addByte(PacketFamily.TALK.asInteger());
        tw.addString(s(client.character, "name"));
        tw.addByte(255);
        tw.addString(message);
        target.send(tw);
    }

    // Request = guild chat
    private static void request(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = TalkRequestClientPacket.deserialize(reader);
        String message = packet.getMessage();
        String guildTag = s(client.character, "guildTag");
        if (guildTag.isEmpty())
            return;
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (!guildTag.equals(s(oc.character, "guildTag")))
                continue;
            EoWriter w = new EoWriter();
            w.addByte(PacketAction.REQUEST.asInteger());
            w.addByte(PacketFamily.TALK.asInteger());
            w.addString(s(client.character, "name"));
            w.addByte(255);
            w.addString(message);
            oc.send(w);
        }
    }

    // Open = party chat
    private static void open(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = TalkOpenClientPacket.deserialize(reader);
        // TODO: party system
    }

    // Msg = global chat
    private static void msg(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = TalkMsgClientPacket.deserialize(reader);
        String message = packet.getMessage();
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            EoWriter w = new EoWriter();
            w.addByte(PacketAction.MSG.asInteger());
            w.addByte(PacketFamily.TALK.asInteger());
            w.addString(s(client.character, "name"));
            w.addByte(255);
            w.addString(message);
            oc.send(w);
        }
    }

    // Admin = admin message
    private static void admin(EOClient client, EoReader reader) {
        if (client.character == null || n(client.character, "admin") < 1)
            return;
        var packet = TalkAdminClientPacket.deserialize(reader);
        String message = packet.getMessage();
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "admin") < 1)
                continue;
            EoWriter w = new EoWriter();
            w.addByte(PacketAction.ADMIN.asInteger());
            w.addByte(PacketFamily.TALK.asInteger());
            w.addString(s(client.character, "name"));
            w.addByte(255);
            w.addString(message);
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
