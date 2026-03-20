import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient } from '../net/EOClient.js';

/**
 * Citizen_Open — Player talks to an innkeeper NPC.
 * Citizen_Request — Sleep cost inquiry.
 * Citizen_Accept — Pay to sleep, restore HP/TP.
 * Citizen_Reply — Subscribe to town citizenship.
 * Citizen_Remove — Unsubscribe from town.
 */
function Citizen_Open(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const npcIndex = reader.getShort();
    const char = client.character;

    const map = client.server.mapManager.get(char.mapId);
    if (!map) return;

    const npc = map.npcs.find(n => n.index === npcIndex && n.alive);
    if (!npc) return;

    // etheos: ENF::Inn = 7
    const enfData = client.server.gameData.getNpc(npc.id);
    if (!enfData || enfData.type !== 7) return;

    // TODO: Load citizenship questions from NPC data
    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.Citizen);
    writer.addThree(enfData.behaviorId || 0);
    writer.addChar(0); // innkeeper_vend (current subscription)
    writer.addShort(0); // session
    writer.addByte(255);
    writer.addString('Question 1?'); writer.addByte(255);
    writer.addString('Question 2?'); writer.addByte(255);
    writer.addString('Question 3?');
    client.send(writer);
}

function Citizen_Request(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const session = reader.getShort();
    const vendorId = reader.getShort();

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

function Citizen_Accept(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const session = reader.getShort();
    const vendorId = reader.getShort();

    const char = client.character;
    const misc = client.server.configLoader.misc;

    const missingHp = Math.max(0, char.maxHp - char.hp);
    const missingTp = Math.max(0, char.maxTp - char.tp);
    const cost = misc.innSleepCostBase + missingHp * misc.innSleepCostPerHP + missingTp * misc.innSleepCostPerTP;

    const goldItem = char.inventory.find((i: any) => i.item_id === 1);
    const hasGold = goldItem ? goldItem.amount : 0;
    if (hasGold < cost) return;

    // Deduct gold
    goldItem!.amount -= cost;
    if (goldItem!.amount <= 0) {
        char.inventory = char.inventory.filter((i: any) => i.item_id !== 1);
    }
    client.server.db.setInventoryItem(char.id, 1, goldItem!.amount || 0);

    // Restore HP/TP
    char.hp = char.maxHp;
    char.tp = char.maxTp;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Accept);
    writer.addByte(PacketFamily.Citizen);
    writer.addInt(goldItem!.amount || 0);
    client.send(writer);
}

function Citizen_Reply(client: EOClient, reader: EoReader): void {
    if (!client.character) return;
    // TODO: Validate citizenship answers
    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Citizen);
    writer.addChar(0); // 0 = all correct
    client.send(writer);
}

function Citizen_Remove(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const char = client.character;
    char.home = '';

    const writer = new EoWriter();
    writer.addByte(PacketAction.Remove);
    writer.addByte(PacketFamily.Citizen);
    writer.addChar(1); // UNSUBSCRIBE_UNSUBSCRIBED
    client.send(writer);
}

PacketHandler.instance.register(PacketFamily.Citizen, PacketAction.Open, Citizen_Open, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Citizen, PacketAction.Request, Citizen_Request, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Citizen, PacketAction.Accept, Citizen_Accept, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Citizen, PacketAction.Reply, Citizen_Reply, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Citizen, PacketAction.Remove, Citizen_Remove, 'playing', 0);
