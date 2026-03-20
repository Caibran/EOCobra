import { Logger } from '../utils/Logger.js';
import {
    PacketFamily,
    PacketAction,
    EoReader,
    EoWriter,
} from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

const TALK_NOTFOUND = 1;

/**
 * Truncate a message to max length.
 */
function limitMessage(message: string, maxLen: number): string {
    if (message.length > maxLen) {
        return message.substring(0, maxLen - 6) + ' [...]';
    }
    return message;
}

/**
 * Talk_Report — Public/local chat message.
 * If message starts with '$' and player has admin access, treat as command.
 *
 * Reference: EOEngine/src/handlers/Talk.cpp
 */
function Talk_Report(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    let message = reader.getString();
    const chatLen = client.server.config.limits.chatLength || 128;
    message = limitMessage(message, chatLen);

    if (!message) return;

    const char = client.character;

    // Admin commands
    if (char.admin > 0 && message.startsWith('$')) {
        Logger.dim('ADMIN', `Command from ${char.name}: ${message}`);
        client.server.adminCommands.handle(client, message);
        return;
    }

    // Broadcast to all players on same map (skip sender — etheos Map::Msg echo=false)
    for (const [, otherClient] of client.server.clients) {
        if (otherClient.id === client.id) continue;
        if (otherClient.state !== ClientState.Playing) continue;
        if (otherClient.character?.mapId !== char.mapId) continue;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Player);
        writer.addByte(PacketFamily.Talk);
        writer.addShort(client.id);
        writer.addString(message);
        otherClient.send(writer);
    }
}

/**
 * Talk_Msg — Global chat message.
 */
function Talk_Msg(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    let message = reader.getString();
    const chatLen = client.server.config.limits.chatLength || 128;
    message = limitMessage(message, chatLen);

    // Broadcast to all Playing clients
    for (const [, otherClient] of client.server.clients) {
        if (otherClient.state !== ClientState.Playing) continue;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Msg);
        writer.addByte(PacketFamily.Talk);
        writer.addString(client.character.name);
        writer.addByte(255);
        writer.addString(message);
        otherClient.send(writer);
    }
}

/**
 * Talk_Tell — Private message to another player.
 */
function Talk_Tell(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    reader.chunkedReadingMode = true;
    const targetName = reader.getString().toLowerCase();
    reader.nextChunk();
    let message = reader.getString();
    const chatLen = client.server.config.limits.chatLength || 128;
    message = limitMessage(message, chatLen);

    // Find target player
    let target: EOClient | undefined;
    for (const [, otherClient] of client.server.clients) {
        if (otherClient.state === ClientState.Playing && otherClient.character?.name === targetName) {
            target = otherClient;
            break;
        }
    }

    if (target && target.character) {
        // Send to target
        const writer = new EoWriter();
        writer.addByte(PacketAction.Tell);
        writer.addByte(PacketFamily.Talk);
        writer.addString(client.character.name);
        writer.addByte(255);
        writer.addString(message);
        target.send(writer);
    } else {
        // Not found
        const writer = new EoWriter();
        writer.addByte(PacketAction.Reply);
        writer.addByte(PacketFamily.Talk);
        writer.addShort(TALK_NOTFOUND);
        writer.addString(targetName);
        client.send(writer);
    }
}

/**
 * Talk_Admin — Admin chat (broadcast to all admins ≥ Guardian).
 */
function Talk_Admin(client: EOClient, reader: EoReader): void {
    if (!client.character || client.character.admin < 2) return;

    let message = reader.getString();
    const chatLen = client.server.config.limits.chatLength || 128;
    message = limitMessage(message, chatLen);

    for (const [, otherClient] of client.server.clients) {
        if (otherClient.state !== ClientState.Playing) continue;
        if (!otherClient.character || otherClient.character.admin < 2) continue;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Admin);
        writer.addByte(PacketFamily.Talk);
        writer.addString(client.character.name);
        writer.addByte(255);
        writer.addString(message);
        otherClient.send(writer);
    }
}

/**
 * Talk_Announce — Server announcement.
 */
function Talk_Announce(client: EOClient, reader: EoReader): void {
    if (!client.character || client.character.admin < 2) return;

    let message = reader.getString();
    const chatLen = client.server.config.limits.chatLength || 128;
    message = limitMessage(message, chatLen);

    for (const [, otherClient] of client.server.clients) {
        if (otherClient.state !== ClientState.Playing) continue;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Announce);
        writer.addByte(PacketFamily.Talk);
        writer.addString(client.character.name);
        writer.addByte(255);
        writer.addString(message);
        otherClient.send(writer);
    }
}

/**
 * Talk_Request — Guild chat.
 * Talk_Open — Party chat.
 * (Placeholder — will implement with guild/party systems)
 */
function Talk_Request(client: EOClient, _reader: EoReader): void {
    // Guild chat — TODO
}

function Talk_Open(client: EOClient, _reader: EoReader): void {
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
