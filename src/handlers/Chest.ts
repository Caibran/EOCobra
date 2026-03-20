import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

/**
 * Chest handler — map chest Open, Add, Take.
 * Uses MapInstance.getChestAt / addChestItem / takeChestItem for in-memory chest storage.
 */
function Chest_Open(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const x = reader.getChar();
    const y = reader.getChar();
    const char = client.character;

    if (Math.abs(char.x - x) + Math.abs(char.y - y) > 1) return;

    const map = client.server.mapManager.get(char.mapId);
    if (!map) return;

    // Validate this is actually a chest tile
    if (!map.isChestTile(x, y)) return;

    const chestItems = map.getChestAt(x, y);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.Chest);
    writer.addChar(x);
    writer.addChar(y);

    for (const item of chestItems) {
        writer.addShort(item.itemId);
        writer.addThree(item.amount);
    }

    client.send(writer);
}

/**
 * Chest_Add — Player puts an item in a chest.
 */
function Chest_Add(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const x = reader.getChar();
    const y = reader.getChar();
    const itemId = reader.getShort();
    const amount = reader.getThree();

    if (amount <= 0) return;

    const char = client.character;
    if (Math.abs(char.x - x) + Math.abs(char.y - y) > 1) return;

    const map = client.server.mapManager.get(char.mapId);
    if (!map) return;
    if (!map.isChestTile(x, y)) return;

    const invItem = char.inventory.find((i: any) => i.item_id === itemId);
    if (!invItem || invItem.amount < amount) return;

    const extra = client.server.configLoader.extra;
    const chestItems = map.getChestAt(x, y);
    if (chestItems.length >= extra.chestSlots) return;

    // Add to chest
    map.addChestItem(x, y, itemId, amount);

    // Remove from inventory
    invItem.amount -= amount;
    if (invItem.amount <= 0) {
        char.inventory = char.inventory.filter((i: any) => i.item_id !== itemId);
    }
    client.server.db.setInventoryItem(char.id, itemId, invItem.amount || 0);

    // Reply
    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Chest);
    writer.addShort(itemId);
    writer.addInt(invItem.amount || 0);
    writer.addChar(char.weight);
    writer.addChar(char.maxWeight);

    const updatedChest = map.getChestAt(x, y);
    for (const item of updatedChest) {
        writer.addShort(item.itemId);
        writer.addThree(item.amount);
    }

    client.send(writer);
}

/**
 * Chest_Take — Player takes an item from a chest.
 */
function Chest_Take(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const x = reader.getChar();
    const y = reader.getChar();
    const itemId = reader.getShort();

    const char = client.character;
    if (Math.abs(char.x - x) + Math.abs(char.y - y) > 1) return;

    const map = client.server.mapManager.get(char.mapId);
    if (!map) return;
    if (!map.isChestTile(x, y)) return;

    const taken = map.takeChestItem(x, y, itemId);
    if (!taken) return;

    // Add to inventory
    const invItem = char.inventory.find((i: any) => i.item_id === itemId);
    if (invItem) {
        invItem.amount += taken.amount;
    } else {
        char.inventory.push({ item_id: itemId, amount: taken.amount });
    }
    const totalInv = invItem ? invItem.amount : taken.amount;
    client.server.db.setInventoryItem(char.id, itemId, totalInv);

    // Reply
    const writer = new EoWriter();
    writer.addByte(PacketAction.Get);
    writer.addByte(PacketFamily.Chest);
    writer.addShort(itemId);
    writer.addThree(taken.amount);
    writer.addChar(char.weight);
    writer.addChar(char.maxWeight);

    const updatedChest = map.getChestAt(x, y);
    for (const item of updatedChest) {
        writer.addShort(item.itemId);
        writer.addThree(item.amount);
    }

    client.send(writer);
}

PacketHandler.instance.register(PacketFamily.Chest, PacketAction.Open, Chest_Open, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Chest, PacketAction.Add, Chest_Add, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Chest, PacketAction.Take, Chest_Take, 'playing', 0.5);
