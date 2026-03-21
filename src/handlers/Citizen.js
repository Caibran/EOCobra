import { PacketFamily, PacketAction, EoWriter, CitizenOpenClientPacket, CitizenRequestClientPacket, CitizenAcceptClientPacket, CitizenReplyClientPacket, CitizenRemoveClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';

function Citizen_Open(client, reader) {
    if (!client.character) return;

    const packet = CitizenOpenClientPacket.deserialize(reader);
    const npcIndex = packet.npcIndex;
    const char = client.character;
    const map = client.server.mapManager.get(char.mapId);
    if (!map) return;
    const npc = map.npcs.find(n => n.index === npcIndex && n.alive);
    if (!npc) return;
    const enfData = client.server.gameData.getNpc(npc.id);
    if (!enfData || enfData.type !== 7) return;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.Citizen);
    writer.addThree(enfData.behaviorId || 0);
    writer.addChar(0);
    writer.addShort(0);
    writer.addByte(255);
    writer.addString('Question 1?'); writer.addByte(255);
    writer.addString('Question 2?'); writer.addByte(255);
    writer.addString('Question 3?');
    client.send(writer);
}

function Citizen_Request(client, reader) {
    if (!client.character) return;

    const packet = CitizenRequestClientPacket.deserialize(reader);
    const char = client.character;
    const misc = client.server.configLoader.misc;
    const missingHp = Math.max(0, char.maxHp - char.hp);
    const missingTp = Math.max(0, char.maxTp - char.tp);
    const cost = misc.innSleepCostBase + missingHp * misc.innSleepCostPerHP + missingTp * misc.innSleepCostPerTP;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Request);
    writer.addByte(PacketFamily.Citizen);
    writer.addInt(cost);
    client.send(writer);
}

function Citizen_Accept(client, reader) {
    if (!client.character) return;

    const packet = CitizenAcceptClientPacket.deserialize(reader);
    const char = client.character;
    const misc = client.server.configLoader.misc;
    const missingHp = Math.max(0, char.maxHp - char.hp);
    const missingTp = Math.max(0, char.maxTp - char.tp);
    const cost = misc.innSleepCostBase + missingHp * misc.innSleepCostPerHP + missingTp * misc.innSleepCostPerTP;

    const goldItem = char.inventory.find((i) => i.item_id === 1);
    const hasGold = goldItem ? goldItem.amount : 0;
    if (hasGold < cost) return;

    goldItem.amount -= cost;
    if (goldItem.amount <= 0) char.inventory = char.inventory.filter((i) => i.item_id !== 1);
    client.server.db.setInventoryItem(char.id, 1, goldItem.amount || 0);

    char.hp = char.maxHp;
    char.tp = char.maxTp;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Accept);
    writer.addByte(PacketFamily.Citizen);
    writer.addInt(goldItem.amount || 0);
    client.send(writer);
}

function Citizen_Reply(client, reader) {
    if (!client.character) return;
    CitizenReplyClientPacket.deserialize(reader);
    // TODO: Validate citizenship answers
    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Citizen);
    writer.addChar(0);
    client.send(writer);
}

function Citizen_Remove(client, reader) {
    if (!client.character) return;
    CitizenRemoveClientPacket.deserialize(reader);
    const char = client.character;
    char.home = '';
    const writer = new EoWriter();
    writer.addByte(PacketAction.Remove);
    writer.addByte(PacketFamily.Citizen);
    writer.addChar(1);
    client.send(writer);
}

PacketHandler.instance.register(PacketFamily.Citizen, PacketAction.Open, Citizen_Open, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Citizen, PacketAction.Request, Citizen_Request, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Citizen, PacketAction.Accept, Citizen_Accept, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Citizen, PacketAction.Reply, Citizen_Reply, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Citizen, PacketAction.Remove, Citizen_Remove, 'playing', 0);
