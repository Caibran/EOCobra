import { PacketFamily, PacketAction, EoWriter, QuestUseClientPacket, QuestAcceptClientPacket, QuestListClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';

function Quest_Use(client, reader) {
    if (!client.character) return;

    const packet = QuestUseClientPacket.deserialize(reader);
    const npcIndex = packet.npcIndex;
    const questId = packet.questId;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Dialog);
    writer.addByte(PacketFamily.Quest);
    writer.addChar(0);
    writer.addShort(0);
    writer.addShort(questId || 0);
    writer.addShort(0);
    writer.addShort(0);
    writer.addByte(255);
    client.send(writer);
}

function Quest_Accept(client, reader) {
    if (!client.character) return;
    QuestAcceptClientPacket.deserialize(reader);
    // TODO: Process quest dialog response
}

function Quest_List(client, reader) {
    if (!client.character) return;

    const packet = QuestListClientPacket.deserialize(reader);
    const page = packet.page;

    const writer = new EoWriter();
    writer.addByte(PacketAction.List);
    writer.addByte(PacketFamily.Quest);
    writer.addChar(page);
    writer.addShort(0);
    client.send(writer);
}

PacketHandler.instance.register(PacketFamily.Quest, PacketAction.Use, Quest_Use, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Quest, PacketAction.Accept, Quest_Accept, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Quest, PacketAction.List, Quest_List, 'playing', 0);
