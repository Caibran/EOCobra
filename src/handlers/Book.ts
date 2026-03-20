import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

/**
 * Book_Request — View a player's quest book (completed quests).
 *
 * etheos: PACKET_BOOK, PACKET_REPLY
 * Format: BreakString(name, home, partner, title, guild, rank),
 *         AddShort(playerID), AddChar(class), AddChar(gender), AddChar(0),
 *         AddChar(icon), AddByte(255), then N× BreakString(questName)
 */
function Book_Request(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const targetId = reader.getShort();

    // Find target
    let target: EOClient | undefined;
    for (const [, other] of client.server.clients) {
        if (other.id === targetId && other.state === ClientState.Playing) {
            target = other;
            break;
        }
    }
    if (!target || !target.character) return;
    const char = target.character;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Book);

    writer.addString(char.name); writer.addByte(255);
    writer.addString(''); writer.addByte(255);              // home
    writer.addString(char.partner || ''); writer.addByte(255);
    writer.addString(char.title || ''); writer.addByte(255);
    writer.addString(char.guildName || ''); writer.addByte(255);
    writer.addString(char.guildRank || ''); writer.addByte(255);

    writer.addShort(target.id);
    writer.addChar(char.clas || 0);
    writer.addChar(char.gender);
    writer.addChar(0);

    // Icon
    let icon = 0;
    if (char.admin >= 4) icon = char.party ? 10 : 5;
    else if (char.admin >= 1) icon = char.party ? 9 : 4;
    else if (char.party) icon = 6;
    writer.addChar(icon);

    writer.addByte(255); // end header

    // Completed quests
    // TODO: Iterate completed quests and add BreakString(questName)

    client.send(writer);
}

PacketHandler.instance.register(PacketFamily.Book, PacketAction.Request, Book_Request, 'playing', 0);
