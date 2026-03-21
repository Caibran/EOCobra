package com.eocobra.handlers;

import com.eocobra.net.*;
import static com.eocobra.utils.CharacterUtils.*;
import dev.cirras.data.*;
import dev.cirras.protocol.Emote;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import dev.cirras.protocol.net.server.*;

public final class EmoteHandler {
    private EmoteHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.EMOTE, PacketAction.REPORT, EmoteHandler::report, "playing", 0.2);
    }

    private static void report(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = EmoteReportClientPacket.deserialize(reader);
        int emote = packet.getEmote().asInteger();
        var reply = new EmotePlayerServerPacket();
        reply.setPlayerId(client.id);
        reply.setEmote(Emote.fromInteger(emote));
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "mapId") != n(client.character, "mapId"))
                continue;
            oc.sendPacket(reply);
        }
    }
}
