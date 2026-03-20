import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient } from '../net/EOClient.js';

/**
 * Board handler — bulletin board Open, Create, Take, Remove.
 * Uses DB-backed board_posts table for persistent storage.
 */
function Board_Open(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const boardId = reader.getShort();
    const config = client.server.configLoader.boards;

    const posts = client.server.db.getBoardPosts(boardId, config.maxPosts);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.Board);
    writer.addChar(boardId);
    writer.addChar(posts.length);

    for (const post of posts) {
        writer.addShort(post.id);
        writer.addByte(255);
        writer.addString(post.author); writer.addByte(255);
        writer.addString(post.subject); writer.addByte(255);
    }

    client.send(writer);
}

function Board_Create(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const boardId = reader.getShort();
    reader.getByte(); // 255 separator
    const subject = reader.getString();
    // Find the break between subject and body
    const raw = subject;
    const sepIdx = raw.indexOf('\xFF');
    let subjectStr = raw;
    let bodyStr = '';
    if (sepIdx !== -1) {
        subjectStr = raw.substring(0, sepIdx);
        bodyStr = raw.substring(sepIdx + 1);
    }

    const char = client.character;
    const config = client.server.configLoader.boards;

    // Limit subject/body length
    subjectStr = subjectStr.substring(0, config.maxSubjectLength);
    bodyStr = bodyStr.substring(0, config.maxPostLength);
    if (!subjectStr.trim()) return;

    // Check post limits
    const existingPosts = client.server.db.getBoardPosts(boardId, config.maxPosts);
    const userPosts = existingPosts.filter(p => p.author.toLowerCase() === char.name.toLowerCase());
    if (userPosts.length >= config.maxUserPosts) return;

    client.server.db.createBoardPost(boardId, char.name, subjectStr, bodyStr);

    // Re-send board to client
    Board_Open(client, reader);
}

function Board_Take(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const boardId = reader.getShort();
    const postId = reader.getShort();

    const post = client.server.db.getBoardPost(postId);
    if (!post || post.board_id !== boardId) return;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Take);
    writer.addByte(PacketFamily.Board);
    writer.addShort(postId);
    writer.addString(post.body); writer.addByte(255);
    client.send(writer);
}

function Board_Remove(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const boardId = reader.getShort();
    const postId = reader.getShort();
    const char = client.character;

    // Only author or admins can delete
    if (char.admin > 0) {
        client.server.db.deleteBoardPost(postId);
    } else {
        client.server.db.deleteBoardPost(postId, char.name);
    }
}

PacketHandler.instance.register(PacketFamily.Board, PacketAction.Open, Board_Open, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Board, PacketAction.Create, Board_Create, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Board, PacketAction.Take, Board_Take, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Board, PacketAction.Remove, Board_Remove, 'playing', 0);
