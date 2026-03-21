import { Logger } from '../utils/Logger.js';
import { PacketFamily, PacketAction, InitInitClientPacket, InitInitServerPacket, InitReply, Version, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';
import { serverVerificationHash } from 'eolib';

/**
 * Init_Init — handles the initial connection handshake.
 *
 * Mirrors etheos/src/handlers/Init.cpp exactly:
 *   Client sends: challenge(Three), version(Char×3), hdid(String)
 *   Server sends: INIT_OK reply with seq bytes, emulti, client ID, and hash response.
 */
function Init_Init(client, reader) {
    const packet = InitInitClientPacket.deserialize(reader);

    client.version = packet.version?.build || 0;
    client.hdid = parseInt(packet.hdid, 10) || 0;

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
            const reply = new InitInitServerPacket();
            reply.replyCode = InitReply.OutOfDate;
            const versionData = new InitInitServerPacket.ReplyCodeDataOutOfDate();
            const v = new Version();
            v.major = 0;
            v.minor = 0;
            v.patch = config.version.patch;
            versionData.version = v;
            reply.replyCodeData = versionData;
            client.sendPacket(reply);
            client.close();
            return;
        }
    }

    // Compute hash response
    const response = serverVerificationHash(packet.challenge);

    // Generate encryption multiples (etheos: rand(6,12))
    const emultiE = randInt(6, 12);
    const emultiD = randInt(6, 12);

    // Initialize sequence — etheos: client->InitNewSequence() then GetSeqInitBytes()
    client.initNewSequence();
    const [s1, s2] = client.getSeqInitBytes();

    // Build INIT_OK reply
    const reply = new InitInitServerPacket();
    reply.replyCode = InitReply.Ok;
    const okData = new InitInitServerPacket.ReplyCodeDataOk();
    okData.seq1 = s1;
    okData.seq2 = s2;
    okData.serverEncryptionMultiple = emultiE;
    okData.clientEncryptionMultiple = emultiD;
    okData.playerId = client.id;
    okData.challengeResponse = response;
    reply.replyCodeData = okData;

    // etheos: SetEMulti then Send, then set state
    client.encodeMultiple = emultiE;
    client.decodeMultiple = emultiD;
    client.sendPacket(reply);
    client.state = ClientState.Initialized;

    Logger.dim('NET', `Client #${client.id} initialized`);
}

function randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

// Register handler
PacketHandler.instance.register(PacketFamily.Init, PacketAction.Init, Init_Init, 'uninitialized', 0);
