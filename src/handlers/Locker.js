import { PacketFamily, PacketAction, EoWriter, LockerOpenClientPacket, LockerAddClientPacket, LockerTakeClientPacket, LockerBuyClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';

function Locker_Open(client, reader) {
    if (!client.character) return;

    const packet = LockerOpenClientPacket.deserialize(reader);
    const x = packet.lockerCoords.x;
    const y = packet.lockerCoords.y;
    const char = client.character;
    if (Math.abs(char.x - x) + Math.abs(char.y - y) > 1) return;

    const bank = char.bank || [];
    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.Locker);
    writer.addChar(x);
    writer.addChar(y);
    for (const item of bank) {
        writer.addShort(item.item_id);
        writer.addThree(item.amount);
    }
    client.send(writer);
}

function Locker_Add(client, reader) {
    if (!client.character) return;

    const packet = LockerAddClientPacket.deserialize(reader);
    const x = packet.lockerCoords.x;
    const y = packet.lockerCoords.y;
    const itemId = packet.depositItem.id;
    let amount = packet.depositItem.amount;
    if (itemId === 1) return;
    if (amount <= 0) return;

    const char = client.character;
    if (Math.abs(char.x - x) + Math.abs(char.y - y) > 1) return;

    const invItem = char.inventory.find((i) => i.item_id === itemId);
    if (!invItem || invItem.amount < amount) return;
    if (!char.bank) char.bank = [];

    const extra = client.server.configLoader.extra;
    const lockerMax = extra.baseBankSize + (char.bankmax || 0) * extra.bankSizeStep;
    const maxPerItem = extra.maxBank;

    const bankItem = char.bank.find((i) => i.item_id === itemId);
    if (bankItem) {
        amount = Math.min(amount, maxPerItem - bankItem.amount);
        if (amount <= 0) return;
        bankItem.amount += amount;
    } else {
        if (char.bank.length >= lockerMax) {
            const specWriter = new EoWriter();
            specWriter.addByte(PacketAction.Spec);
            specWriter.addByte(PacketFamily.Locker);
            specWriter.addChar(lockerMax);
            client.send(specWriter);
            return;
        }
        amount = Math.min(amount, maxPerItem);
        char.bank.push({ item_id: itemId, amount });
    }

    invItem.amount -= amount;
    if (invItem.amount <= 0) char.inventory = char.inventory.filter((i) => i.item_id !== itemId);
    client.server.db.setInventoryItem(char.id, itemId, invItem.amount || 0);
    client.server.db.setBankItem(char.id, itemId, bankItem ? bankItem.amount : amount);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Locker);
    writer.addShort(itemId);
    writer.addInt(invItem.amount || 0);
    writer.addChar(char.weight);
    writer.addChar(char.maxWeight);
    for (const item of char.bank) {
        writer.addShort(item.item_id);
        writer.addThree(item.amount);
    }
    client.send(writer);
}

function Locker_Take(client, reader) {
    if (!client.character) return;

    const packet = LockerTakeClientPacket.deserialize(reader);
    const x = packet.lockerCoords.x;
    const y = packet.lockerCoords.y;
    const itemId = packet.takeItemId;
    const char = client.character;
    if (Math.abs(char.x - x) + Math.abs(char.y - y) > 1) return;
    if (!char.bank) return;

    const bankItem = char.bank.find((i) => i.item_id === itemId);
    if (!bankItem || bankItem.amount <= 0) return;

    const taken = bankItem.amount;
    const invItem = char.inventory.find((i) => i.item_id === itemId);
    if (invItem) { invItem.amount += taken; }
    else { char.inventory.push({ item_id: itemId, amount: taken }); }
    const totalInv = invItem ? invItem.amount : taken;
    client.server.db.setInventoryItem(char.id, itemId, totalInv);

    bankItem.amount -= taken;
    if (bankItem.amount <= 0) char.bank = char.bank.filter((i) => i.item_id !== itemId);
    client.server.db.setBankItem(char.id, itemId, bankItem.amount || 0);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Get);
    writer.addByte(PacketFamily.Locker);
    writer.addShort(itemId);
    writer.addThree(taken);
    writer.addChar(char.weight);
    writer.addChar(char.maxWeight);
    for (const item of char.bank) {
        writer.addShort(item.item_id);
        writer.addThree(item.amount);
    }
    client.send(writer);
}

function Locker_Buy(client, reader) {
    if (!client.character) return;

    LockerBuyClientPacket.deserialize(reader);

    const char = client.character;
    const extra = client.server.configLoader.extra;
    const bankmax = char.bankmax || 0;
    if (bankmax >= extra.maxBankUpgrades) return;

    const cost = extra.bankUpgradeBase + bankmax * extra.bankUpgradeStep;
    const goldItem = char.inventory.find((i) => i.item_id === 1);
    const hasGold = goldItem ? goldItem.amount : 0;
    if (hasGold < cost) return;

    goldItem.amount -= cost;
    if (goldItem.amount <= 0) char.inventory = char.inventory.filter((i) => i.item_id !== 1);
    client.server.db.setInventoryItem(char.id, 1, goldItem.amount || 0);

    char.bankmax = bankmax + 1;
    client.server.db.setBankmax(char.id, char.bankmax);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Buy);
    writer.addByte(PacketFamily.Locker);
    writer.addInt(goldItem.amount || 0);
    writer.addChar(char.bankmax);
    client.send(writer);
}

PacketHandler.instance.register(PacketFamily.Locker, PacketAction.Open, Locker_Open, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Locker, PacketAction.Add, Locker_Add, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Locker, PacketAction.Take, Locker_Take, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Locker, PacketAction.Buy, Locker_Buy, 'playing', 0.5);
