import { PacketFamily, PacketAction, EoWriter, BankOpenClientPacket, BankAddClientPacket, BankTakeClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';

function Bank_Open(client, reader) {
    if (!client.character) return;

    const packet = BankOpenClientPacket.deserialize(reader);
    const npcIndex = packet.npcIndex;

    const char = client.character;
    const map = client.server.mapManager.get(char.mapId);
    if (!map) return;
    const npc = map.npcs.find(n => n.index === npcIndex && n.alive);
    if (!npc) return;
    const enfData = client.server.gameData.getNpc(npc.id);
    if (!enfData || enfData.type !== 6) return;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.Bank);
    writer.addInt(char.goldbank || 0);
    writer.addThree(0);
    writer.addChar(char.bankmax || 0);
    client.send(writer);
}

function Bank_Add(client, reader) {
    if (!client.character) return;

    const packet = BankAddClientPacket.deserialize(reader);
    let amount = packet.amount;
    if (amount <= 0) return;

    const char = client.character;
    const goldItem = char.inventory.find((i) => i.item_id === 1);
    const hasGold = goldItem ? goldItem.amount : 0;
    amount = Math.min(amount, hasGold);
    if (amount <= 0) return;

    const maxBankGold = client.server.configLoader.limits.maxBankGold;
    const newBank = (char.goldbank || 0) + amount;
    if (newBank > maxBankGold) return;

    if (goldItem) goldItem.amount -= amount;
    if (goldItem && goldItem.amount <= 0) char.inventory = char.inventory.filter((i) => i.item_id !== 1);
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

function Bank_Take(client, reader) {
    if (!client.character) return;

    const packet = BankTakeClientPacket.deserialize(reader);
    let amount = packet.amount;
    if (amount <= 0) return;

    const char = client.character;
    const bankGold = char.goldbank || 0;
    amount = Math.min(amount, bankGold);
    if (amount <= 0) return;

    char.goldbank = bankGold - amount;
    const goldItem = char.inventory.find((i) => i.item_id === 1);
    if (goldItem) { goldItem.amount += amount; }
    else { char.inventory.push({ item_id: 1, amount }); }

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
