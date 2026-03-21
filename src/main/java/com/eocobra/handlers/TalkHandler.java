package com.eocobra.handlers;

import com.eocobra.net.*;
import static com.eocobra.utils.CharacterUtils.*;
import dev.cirras.data.EoReader;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import dev.cirras.protocol.net.server.*;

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
        var reply = new TalkPlayerServerPacket();
        reply.setPlayerId(client.id);
        reply.setMessage(message);
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "mapId") != n(chr, "mapId"))
                continue;
            oc.sendPacket(reply);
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
            var reply = new TalkReplyServerPacket();
            reply.setReplyCode(TalkReply.NOT_FOUND);
            reply.setName(targetName);
            client.sendPacket(reply);
            return;
        }
        var reply = new TalkTellServerPacket();
        reply.setPlayerName(s(client.character, "name"));
        reply.setMessage(message);
        target.sendPacket(reply);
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
        var reply = new TalkRequestServerPacket();
        reply.setPlayerName(s(client.character, "name"));
        reply.setMessage(message);
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (!guildTag.equals(s(oc.character, "guildTag")))
                continue;
            oc.sendPacket(reply);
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
        var reply = new TalkMsgServerPacket();
        reply.setPlayerName(s(client.character, "name"));
        reply.setMessage(message);
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            oc.sendPacket(reply);
        }
    }

    // Admin = admin message
    private static void admin(EOClient client, EoReader reader) {
        if (client.character == null || n(client.character, "admin") < 1)
            return;
        var packet = TalkAdminClientPacket.deserialize(reader);
        String message = packet.getMessage();
        var reply = new TalkAdminServerPacket();
        reply.setPlayerName(s(client.character, "name"));
        reply.setMessage(message);
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "admin") < 1)
                continue;
            oc.sendPacket(reply);
        }
    }

}
