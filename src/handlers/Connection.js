import { Logger } from '../utils/Logger.js';
import { PacketFamily, PacketAction, ConnectionAcceptClientPacket, ConnectionPingClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';

/**
 * Connection_Accept — Client confirms the init handshake data.
 * Validates emulti values and client ID match.
 */
function Connection_Accept(client, reader) {
    const packet = ConnectionAcceptClientPacket.deserialize(reader);

    if (packet.clientEncryptionMultiple !== client.decodeMultiple ||
        packet.serverEncryptionMultiple !== client.encodeMultiple ||
        packet.playerId !== client.id) {
        Logger.warn('NET', `Client #${client.id} accept mismatch`);
        client.close();
        return;
    }

    client.accepted = true;
    Logger.dim('NET', `Client #${client.id} connection accepted`);
}

/**
 * Connection_Ping — Client responds to keepalive ping.
 * Updates the sequence start and clears the needPong flag.
 */
function Connection_Ping(client, reader) {
    // eolib handles the "k" validation internally
    ConnectionPingClientPacket.deserialize(reader);

    // PongNewSequence is called in EOClient.processPacket BEFORE this handler
    // (matching etheos Execute flow), and needPong is cleared here
    client.needPong = false;
}

// Register handlers
PacketHandler.instance.register(PacketFamily.Connection, PacketAction.Accept, Connection_Accept, 'menu', 0);
PacketHandler.instance.register(PacketFamily.Connection, PacketAction.Ping, Connection_Ping, 'any', 0);
