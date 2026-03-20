import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient } from '../net/EOClient.js';

/**
 * Quest_Use — Player talks to a quest NPC.
 * Quest_Accept — Player responds to quest dialog.
 * Quest_List — Player views quest progress/history.
 *
 * TODO: Implement full quest system. Currently stubs.
 */
function Quest_Use(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const npcIndex = reader.getShort();
    const questId = reader.getShort();

    // TODO: Look up quest, build dialog
    // For now, send an empty dialog response
    const writer = new EoWriter();
    writer.addByte(PacketAction.Dialog);
    writer.addByte(PacketFamily.Quest);
    writer.addChar(0); // quest count
    writer.addShort(0); // vendor id
    writer.addShort(questId || 0);
    writer.addShort(0); // session
    writer.addShort(0); // dialog id
    writer.addByte(255);
    client.send(writer);
}

function Quest_Accept(client: EOClient, reader: EoReader): void {
    if (!client.character) return;
    // TODO: Process quest dialog response
    // Read: GetShort(session), GetShort(dialogId), GetShort(questId), GetShort(npcIndex), GetChar(type)
}

function Quest_List(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const page = reader.getChar();

    const writer = new EoWriter();
    writer.addByte(PacketAction.List);
    writer.addByte(PacketFamily.Quest);
    writer.addChar(page);
    writer.addShort(0); // quest count
    // TODO: List quest progress/history
    client.send(writer);
}

PacketHandler.instance.register(PacketFamily.Quest, PacketAction.Use, Quest_Use, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Quest, PacketAction.Accept, Quest_Accept, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Quest, PacketAction.List, Quest_List, 'playing', 0);
