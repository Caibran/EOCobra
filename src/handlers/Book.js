import { PacketFamily, PacketAction, EoWriter, BookRequestClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';

function Book_Request(client, reader) {
    if (!client.character) return;

    const packet = BookRequestClientPacket.deserialize(reader);
    const targetId = packet.playerId;

    let target;
    for (const [, other] of client.server.clients) {
        if (other.id === targetId && other.state === ClientState.Playing) { target = other; break; }
    }
    if (!target || !target.character) return;

    const char = target.character;
    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Book);
    writer.addString(char.name); writer.addByte(255);
    writer.addString(''); writer.addByte(255);
    writer.addString(char.partner || ''); writer.addByte(255);
    writer.addString(char.title || ''); writer.addByte(255);
    writer.addString(char.guildName || ''); writer.addByte(255);
    writer.addString(char.guildRank || ''); writer.addByte(255);
    writer.addShort(target.id);
    writer.addChar(char.clas || 0);
    writer.addChar(char.gender);
    writer.addChar(0);
    let icon = 0;
    if (char.admin >= 4) icon = char.party ? 10 : 5;
    else if (char.admin >= 1) icon = char.party ? 9 : 4;
    else if (char.party) icon = 6;
    writer.addChar(icon);
    writer.addByte(255);
    // TODO: Iterate completed quests and add BreakString(questName)
    client.send(writer);
}

PacketHandler.instance.register(PacketFamily.Book, PacketAction.Request, Book_Request, 'playing', 0);
