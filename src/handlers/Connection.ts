import { Logger } from '../utils/Logger.js';
import {
    PacketFamily,
    PacketAction,
    EoReader,
    EoWriter,
} from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

/**
 * Connection_Accept — Client confirms the init handshake data.
 * Validates emulti values and client ID match.
 *
 * Reference: EOEngine/src/handlers/Connection.cpp
 */
function Connection_Accept(client: EOClient, reader: EoReader): void {
    const emultiD = reader.getShort();
    const emultiE = reader.getShort();
    const clientId = reader.getShort();

    if (emultiD !== client.decodeMultiple || emultiE !== client.encodeMultiple || clientId !== client.id) {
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
 *
 * Reference: EOEngine/src/handlers/Connection.cpp
 */
function Connection_Ping(client: EOClient, reader: EoReader): void {
    // etheos: check for "k" response, close if wrong
    const response = reader.getFixedString(reader.remaining);
    if (response !== 'k') {
        client.close();
        return;
    }

    // PongNewSequence is called in EOClient.processPacket BEFORE this handler
    // (matching etheos Execute flow), and needPong is cleared here
    client.needPong = false;
}

// Register handlers
PacketHandler.instance.register(
    PacketFamily.Connection,
    PacketAction.Accept,
    Connection_Accept,
    'menu',
    0
);

PacketHandler.instance.register(
    PacketFamily.Connection,
    PacketAction.Ping,
    Connection_Ping,
    'any',
    0
);
