package com.eocobra.handlers;

import com.eocobra.net.*;
import com.eocobra.utils.*;
import dev.cirras.data.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;

public final class ConnectionHandler {
    private ConnectionHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.CONNECTION, PacketAction.ACCEPT, ConnectionHandler::accept, "menu", 0);
        h.register(PacketFamily.CONNECTION, PacketAction.PING, ConnectionHandler::ping, "any", 0);
    }

    private static void accept(EOClient client, EoReader reader) {
        var packet = ConnectionAcceptClientPacket.deserialize(reader);
        if (packet.getClientEncryptionMultiple() != client.decodeMultiple
                || packet.getServerEncryptionMultiple() != client.encodeMultiple || packet.getPlayerId() != client.id) {
            Logger.warn("NET", "Client #" + client.id + " accept mismatch");
            client.close();
            return;
        }
        client.accepted = true;
        Logger.dim("NET", "Client #" + client.id + " connection accepted");
    }

    private static void ping(EOClient client, EoReader reader) {
        ConnectionPingClientPacket.deserialize(reader);
        client.needPong = false;
    }
}
