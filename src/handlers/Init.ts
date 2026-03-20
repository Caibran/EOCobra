import { Logger } from '../utils/Logger.js';
import {
    PacketFamily,
    PacketAction,
    EoWriter,
    EoReader,
    serverVerificationHash,
} from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

/**
 * Init_Init — handles the initial connection handshake.
 *
 * Mirrors etheos/src/handlers/Init.cpp exactly:
 *   Client sends: challenge(Three), unknown(Char×2), version(Char), unknown(Char×2), hdid(EndString)
 *   Server sends: INIT_OK reply with seq bytes, emulti, client ID, and hash response.
 */
function Init_Init(client: EOClient, reader: EoReader): void {
    const challenge = reader.getThree();
    reader.getChar(); // unknown
    reader.getChar(); // unknown
    client.version = reader.getChar();
    reader.getChar(); // unknown
    reader.getChar(); // unknown

    // Parse HDID (hardware device ID) — etheos uses GetEndString()
    try {
        const hdidStr = reader.getFixedString(reader.remaining);
        client.hdid = parseInt(hdidStr, 10) || 0;
    } catch {
        client.close();
        return;
    }

    // Check max connections per PC (HDID)
    const maxPerPC = client.server.config.limits.maxConnectionsPerPC;
    if (maxPerPC > 0) {
        const pcCount = client.server.countByHDID(client.hdid, client.remoteAddress);
        if (pcCount > maxPerPC) {
            Logger.warn('NET', `Client #${client.id} rejected: too many connections from HDID`);
            client.close();
            return;
        }
    }

    // Version check
    const config = client.server.config;
    if (config.version.check) {
        if (client.version < config.version.patch) {
            const writer = new EoWriter();
            writer.addByte(PacketAction.Init);
            writer.addByte(PacketFamily.Init);
            writer.addByte(1); // INIT_OUT_OF_DATE
            writer.addChar(0); // major
            writer.addChar(0); // minor
            writer.addChar(config.version.patch);
            client.send(writer);
            client.close();
            return;
        }
    }

    // Compute hash response
    const response = serverVerificationHash(challenge);

    // Generate encryption multiples (etheos: rand(6,12))
    const emultiE = randInt(6, 12);
    const emultiD = randInt(6, 12);

    // Initialize sequence — etheos: client->InitNewSequence() then GetSeqInitBytes()
    client.initNewSequence();
    const [s1, s2] = client.getSeqInitBytes();

    // Build INIT_OK reply — etheos order:
    //   AddByte(INIT_OK), AddByte(s1), AddByte(s2), AddByte(emulti_e), AddByte(emulti_d),
    //   AddShort(client_id), AddThree(response)
    const writer = new EoWriter();
    writer.addByte(PacketAction.Init);
    writer.addByte(PacketFamily.Init);
    writer.addByte(2); // INIT_OK
    writer.addByte(s1);
    writer.addByte(s2);
    writer.addByte(emultiE);
    writer.addByte(emultiD);
    writer.addShort(client.id);
    writer.addThree(response);

    // etheos: SetEMulti then Send, then set state
    client.encodeMultiple = emultiE;
    client.decodeMultiple = emultiD;

    client.send(writer);

    client.state = ClientState.Initialized;

    Logger.dim('NET', `Client #${client.id} initialized`);
}

function randInt(min: number, max: number): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

// Register handler
PacketHandler.instance.register(
    PacketFamily.Init,
    PacketAction.Init,
    Init_Init,
    'uninitialized',
    0
);
