import { Logger } from '../utils/Logger.js';
import { PacketFamily, PacketAction, TalkReportClientPacket, TalkMsgClientPacket, TalkTellClientPacket, TalkAdminClientPacket, TalkAnnounceClientPacket, TalkPlayerServerPacket, TalkMsgServerPacket, TalkTellServerPacket, TalkReplyServerPacket, TalkAdminServerPacket, TalkAnnounceServerPacket, TalkReply, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';

/**
 * Truncate a message to max length.
 */
function limitMessage(message, maxLen) {
    if (message.length > maxLen) {
        return message.substring(0, maxLen - 6) + ' [...]';
    }
    return message;
}

/**
 * Talk_Report — Public/local chat message.
 */
function Talk_Report(client, reader) {
    if (!client.character) return;

    const packet = TalkReportClientPacket.deserialize(reader);
    const chatLen = client.server.config.limits.chatLength || 128;
    let message = limitMessage(packet.message, chatLen);
    if (!message) return;

    const char = client.character;

    // Admin commands
    if (char.admin > 0 && message.startsWith('$')) {
        Logger.dim('ADMIN', `Command from ${char.name}: ${message}`);
        client.server.adminCommands.handle(client, message);
        return;
    }

    // Broadcast to all players on same map
    const reply = new TalkPlayerServerPacket();
    reply.playerId = client.id;
    reply.message = message;

    for (const [, otherClient] of client.server.clients) {
        if (otherClient.id === client.id) continue;
        if (otherClient.state !== ClientState.Playing) continue;
        if (otherClient.character?.mapId !== char.mapId) continue;
        otherClient.sendPacket(reply);
    }
}

/**
 * Talk_Msg — Global chat message.
 */
function Talk_Msg(client, reader) {
    if (!client.character) return;

    const packet = TalkMsgClientPacket.deserialize(reader);
    const chatLen = client.server.config.limits.chatLength || 128;
    let message = limitMessage(packet.message, chatLen);

    const reply = new TalkMsgServerPacket();
    reply.playerName = client.character.name;
    reply.message = message;

    for (const [, otherClient] of client.server.clients) {
        if (otherClient.state !== ClientState.Playing) continue;
        otherClient.sendPacket(reply);
    }
}

/**
 * Talk_Tell — Private message to another player.
 */
function Talk_Tell(client, reader) {
    if (!client.character) return;

    const packet = TalkTellClientPacket.deserialize(reader);
    const targetName = packet.name.toLowerCase();
    const chatLen = client.server.config.limits.chatLength || 128;
    let message = limitMessage(packet.message, chatLen);

    // Find target player
    let target;
    for (const [, otherClient] of client.server.clients) {
        if (otherClient.state === ClientState.Playing && otherClient.character?.name === targetName) {
            target = otherClient;
            break;
        }
    }

    if (target && target.character) {
        const reply = new TalkTellServerPacket();
        reply.playerName = client.character.name;
        reply.message = message;
        target.sendPacket(reply);
    } else {
        const reply = new TalkReplyServerPacket();
        reply.replyCode = TalkReply.NotFound;
        reply.name = targetName;
        client.sendPacket(reply);
    }
}

/**
 * Talk_Admin — Admin chat (broadcast to all admins).
 */
function Talk_Admin(client, reader) {
    if (!client.character || client.character.admin < 2) return;

    const packet = TalkAdminClientPacket.deserialize(reader);
    const chatLen = client.server.config.limits.chatLength || 128;
    let message = limitMessage(packet.message, chatLen);

    const reply = new TalkAdminServerPacket();
    reply.playerName = client.character.name;
    reply.message = message;

    for (const [, otherClient] of client.server.clients) {
        if (otherClient.state !== ClientState.Playing) continue;
        if (!otherClient.character || otherClient.character.admin < 2) continue;
        otherClient.sendPacket(reply);
    }
}

/**
 * Talk_Announce — Server announcement.
 */
function Talk_Announce(client, reader) {
    if (!client.character || client.character.admin < 2) return;

    const packet = TalkAnnounceClientPacket.deserialize(reader);
    const chatLen = client.server.config.limits.chatLength || 128;
    let message = limitMessage(packet.message, chatLen);

    const reply = new TalkAnnounceServerPacket();
    reply.playerName = client.character.name;
    reply.message = message;

    for (const [, otherClient] of client.server.clients) {
        if (otherClient.state !== ClientState.Playing) continue;
        otherClient.sendPacket(reply);
    }
}

/**
 * Talk_Request — Guild chat.
 * Talk_Open — Party chat.
 */
function Talk_Request(client, _reader) {
    // Guild chat — TODO
}
function Talk_Open(client, _reader) {
    // Party chat — TODO
}

// Register handlers
PacketHandler.instance.register(PacketFamily.Talk, PacketAction.Report, Talk_Report, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Talk, PacketAction.Msg, Talk_Msg, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Talk, PacketAction.Tell, Talk_Tell, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Talk, PacketAction.Admin, Talk_Admin, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Talk, PacketAction.Announce, Talk_Announce, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Talk, PacketAction.Request, Talk_Request, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Talk, PacketAction.Open, Talk_Open, 'playing', 0);
