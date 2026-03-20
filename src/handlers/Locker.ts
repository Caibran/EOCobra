import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient } from '../net/EOClient.js';

/**
 * Locker_Open — Player opens their bank locker.
 *
 * etheos: PACKET_LOCKER, PACKET_OPEN
 * Read: GetChar(x), GetChar(y)
 * Reply: AddChar(x), AddChar(y), then N× AddShort(id)+AddThree(amount)
 */
function Locker_Open(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const x = reader.getChar();
    const y = reader.getChar();
    const char = client.character;

    if (Math.abs(char.x - x) + Math.abs(char.y - y) > 1) return;

    // TODO: Validate BankVault tile spec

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

/**
 * Locker_Add — Player deposits an item into locker.
 *
 * etheos: PACKET_LOCKER, PACKET_ADD
 * Read: GetChar(x), GetChar(y), GetShort(item), GetThree(amount)
 * Reply (LOCKER:REPLY): AddShort(id), AddInt(remaining), AddChar(weight), AddChar(maxweight),
 *   then bank contents
 * Full reply (LOCKER:SPEC) if locker full: AddChar(lockermax)
 */
function Locker_Add(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const x = reader.getChar();
    const y = reader.getChar();
    const itemId = reader.getShort();
    let amount = reader.getThree();

    if (itemId === 1) return; // Can't store gold in locker
    if (amount <= 0) return;

    const char = client.character;
    if (Math.abs(char.x - x) + Math.abs(char.y - y) > 1) return;

    const invItem = char.inventory.find((i: any) => i.item_id === itemId);
    if (!invItem || invItem.amount < amount) return;

    if (!char.bank) char.bank = [];

    const extra = client.server.configLoader.extra;
    const lockerMax = extra.baseBankSize + (char.bankmax || 0) * extra.bankSizeStep;
    const maxPerItem = extra.maxBank;

    // Check if item already in bank
    const bankItem = char.bank.find((i: any) => i.item_id === itemId);
    if (bankItem) {
        amount = Math.min(amount, maxPerItem - bankItem.amount);
        if (amount <= 0) return;
        bankItem.amount += amount;
    } else {
        // Check if locker is full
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

    // Remove from inventory
    invItem.amount -= amount;
    if (invItem.amount <= 0) {
        char.inventory = char.inventory.filter((i: any) => i.item_id !== itemId);
    }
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

/**
 * Locker_Take — Player withdraws an item from locker.
 *
 * etheos: PACKET_LOCKER, PACKET_TAKE
 * Read: GetChar(x), GetChar(y), GetShort(item)
 * Reply (LOCKER:GET): AddShort(id), AddThree(amount), AddChar(weight), AddChar(maxweight),
 *   then bank contents
 */
function Locker_Take(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const x = reader.getChar();
    const y = reader.getChar();
    const itemId = reader.getShort();

    const char = client.character;
    if (Math.abs(char.x - x) + Math.abs(char.y - y) > 1) return;

    if (!char.bank) return;

    const bankItem = char.bank.find((i: any) => i.item_id === itemId);
    if (!bankItem || bankItem.amount <= 0) return;

    const taken = bankItem.amount;

    // Add to inventory
    const invItem = char.inventory.find((i: any) => i.item_id === itemId);
    if (invItem) {
        invItem.amount += taken;
    } else {
        char.inventory.push({ item_id: itemId, amount: taken });
    }
    const totalInv = invItem ? invItem.amount : taken;
    client.server.db.setInventoryItem(char.id, itemId, totalInv);

    // Remove from bank
    bankItem.amount -= taken;
    if (bankItem.amount <= 0) {
        char.bank = char.bank.filter((i: any) => i.item_id !== itemId);
    }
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

/**
 * Locker_Buy — Player upgrades their locker size.
 *
 * etheos: PACKET_LOCKER, PACKET_BUY
 * Reply: AddInt(hasGold), AddChar(bankmax)
 */
function Locker_Buy(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const char = client.character;
    const extra = client.server.configLoader.extra;

    const bankmax = char.bankmax || 0;
    if (bankmax >= extra.maxBankUpgrades) return;

    const cost = extra.bankUpgradeBase + bankmax * extra.bankUpgradeStep;

    const goldItem = char.inventory.find((i: any) => i.item_id === 1);
    const hasGold = goldItem ? goldItem.amount : 0;
    if (hasGold < cost) return;

    // Deduct gold
    goldItem!.amount -= cost;
    if (goldItem!.amount <= 0) {
        char.inventory = char.inventory.filter((i: any) => i.item_id !== 1);
    }
    client.server.db.setInventoryItem(char.id, 1, goldItem!.amount || 0);

    // Upgrade
    char.bankmax = bankmax + 1;
    client.server.db.setBankmax(char.id, char.bankmax);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Buy);
    writer.addByte(PacketFamily.Locker);
    writer.addInt(goldItem!.amount || 0);
    writer.addChar(char.bankmax);
    client.send(writer);
}

PacketHandler.instance.register(PacketFamily.Locker, PacketAction.Open, Locker_Open, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Locker, PacketAction.Add, Locker_Add, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Locker, PacketAction.Take, Locker_Take, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Locker, PacketAction.Buy, Locker_Buy, 'playing', 0.5);
