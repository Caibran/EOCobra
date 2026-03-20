import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient } from '../net/EOClient.js';

/**
 * Bank_Open — Player talks to a banker NPC.
 *
 * etheos: PACKET_BANK, PACKET_OPEN
 * Read: GetShort(npcIndex)
 * Reply: AddInt(goldbank), AddThree(0/session), AddChar(bankmax)
 */
function Bank_Open(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const npcIndex = reader.getShort();
    const char = client.character;

    // Validate NPC is a bank type and in range
    const map = client.server.mapManager.get(char.mapId);
    if (!map) return;

    const npc = map.npcs.find(n => n.index === npcIndex && n.alive);
    if (!npc) return;

    const enfData = client.server.gameData.getNpc(npc.id);
    if (!enfData || enfData.type !== 6) return; // ENF::Bank = 6

    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.Bank);
    writer.addInt(char.goldbank || 0);
    writer.addThree(0); // session token
    writer.addChar(char.bankmax || 0);
    client.send(writer);
}

/**
 * Bank_Add — Deposit gold.
 *
 * etheos: PACKET_BANK, PACKET_ADD
 * Read: GetInt(amount)
 * Reply: AddInt(hasGold), AddInt(goldbank)
 */
function Bank_Add(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    let amount = reader.getInt();
    if (amount <= 0) return;

    const char = client.character;
    const goldItem = char.inventory.find((i: any) => i.item_id === 1);
    const hasGold = goldItem ? goldItem.amount : 0;
    amount = Math.min(amount, hasGold);
    if (amount <= 0) return;

    const maxBankGold = client.server.configLoader.limits.maxBankGold;
    const newBank = (char.goldbank || 0) + amount;
    if (newBank > maxBankGold) return;

    // Remove gold from inventory
    if (goldItem) goldItem.amount -= amount;
    if (goldItem && goldItem.amount <= 0) {
        char.inventory = char.inventory.filter((i: any) => i.item_id !== 1);
    }
    char.goldbank = newBank;

    client.server.db.setInventoryItem(char.id, 1, goldItem ? goldItem.amount : 0);
    client.server.db.setGoldbank(char.id, char.goldbank);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Bank);
    writer.addInt(goldItem ? goldItem.amount : 0);
    writer.addInt(char.goldbank);
    client.send(writer);
}

/**
 * Bank_Take — Withdraw gold.
 *
 * etheos: PACKET_BANK, PACKET_TAKE
 * Read: GetInt(amount)
 * Reply: AddInt(hasGold), AddInt(goldbank)
 */
function Bank_Take(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    let amount = reader.getInt();
    if (amount <= 0) return;

    const char = client.character;
    const bankGold = char.goldbank || 0;
    amount = Math.min(amount, bankGold);
    if (amount <= 0) return;

    char.goldbank = bankGold - amount;

    // Add to inventory
    const goldItem = char.inventory.find((i: any) => i.item_id === 1);
    if (goldItem) {
        goldItem.amount += amount;
    } else {
        char.inventory.push({ item_id: 1, amount });
    }

    const totalGold = goldItem ? goldItem.amount : amount;
    client.server.db.setInventoryItem(char.id, 1, totalGold);
    client.server.db.setGoldbank(char.id, char.goldbank);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Bank);
    writer.addInt(totalGold);
    writer.addInt(char.goldbank);
    client.send(writer);
}

PacketHandler.instance.register(PacketFamily.Bank, PacketAction.Open, Bank_Open, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Bank, PacketAction.Add, Bank_Add, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Bank, PacketAction.Take, Bank_Take, 'playing', 0.5);
