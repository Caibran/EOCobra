import { PacketFamily, PacketAction, EoWriter, BoardOpenClientPacket, BoardCreateClientPacket, BoardTakeClientPacket, BoardRemoveClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';

function Board_Open(client, reader) {
    if (!client.character) return;

    const packet = BoardOpenClientPacket.deserialize(reader);
    const boardId = packet.boardId;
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
        writer.addString(post.author);
        writer.addByte(255);
        writer.addString(post.subject);
        writer.addByte(255);
    }
    client.send(writer);
}

function Board_Create(client, reader) {
    if (!client.character) return;

    const packet = BoardCreateClientPacket.deserialize(reader);
    const boardId = packet.boardId;
    let subjectStr = packet.postSubject || '';
    let bodyStr = packet.postBody || '';

    const char = client.character;
    const config = client.server.configLoader.boards;
    subjectStr = subjectStr.substring(0, config.maxSubjectLength);
    bodyStr = bodyStr.substring(0, config.maxPostLength);
    if (!subjectStr.trim()) return;

    const existingPosts = client.server.db.getBoardPosts(boardId, config.maxPosts);
    const userPosts = existingPosts.filter(p => p.author.toLowerCase() === char.name.toLowerCase());
    if (userPosts.length >= config.maxUserPosts) return;

    client.server.db.createBoardPost(boardId, char.name, subjectStr, bodyStr);

    // Re-send board listing
    const posts = client.server.db.getBoardPosts(boardId, config.maxPosts);
    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.Board);
    writer.addChar(boardId);
    writer.addChar(posts.length);
    for (const post of posts) {
        writer.addShort(post.id);
        writer.addByte(255);
        writer.addString(post.author);
        writer.addByte(255);
        writer.addString(post.subject);
        writer.addByte(255);
    }
    client.send(writer);
}

function Board_Take(client, reader) {
    if (!client.character) return;

    const packet = BoardTakeClientPacket.deserialize(reader);
    const boardId = packet.boardId;
    const postId = packet.postId;
    const post = client.server.db.getBoardPost(postId);
    if (!post || post.board_id !== boardId) return;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Take);
    writer.addByte(PacketFamily.Board);
    writer.addShort(postId);
    writer.addString(post.body);
    writer.addByte(255);
    client.send(writer);
}

function Board_Remove(client, reader) {
    if (!client.character) return;

    const packet = BoardRemoveClientPacket.deserialize(reader);
    const postId = packet.postId;
    const char = client.character;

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
