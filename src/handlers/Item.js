import { Logger } from '../utils/Logger.js';
import { PacketFamily, PacketAction, EoWriter, ItemUseClientPacket, ItemDropClientPacket, ItemJunkClientPacket, ItemGetClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';

/**
 * Item_Use — Player uses an item from inventory.
 */
function Item_Use(client, reader) {
    if (!client.character) return;

    const packet = ItemUseClientPacket.deserialize(reader);
    const itemId = packet.itemId;
    const char = client.character;

    const invItem = char.inventory.find((i) => i.item_id === itemId);
    if (!invItem || invItem.amount < 1) return;

    const itemData = client.server.gameData.getItem(itemId);
    if (!itemData) return;

    // TODO: Implement type-specific item use
    Logger.dim('WORLD', `${char.name} used item ${itemId}`);
}

/**
 * Item_Drop — Player drops an item on the ground.
 */
function Item_Drop(client, reader) {
    if (!client.character) return;

    const packet = ItemDropClientPacket.deserialize(reader);
    const itemId = packet.item.id;
    const amount = packet.item.amount;
    const coords = packet.coords;

    const char = client.character;
    const invItem = char.inventory.find((i) => i.item_id === itemId);
    if (!invItem || invItem.amount < amount || amount <= 0) return;

    const maxDrop = client.server.config.limits.maxDrop || 1000000000;
    const dropAmount = Math.min(amount, invItem.amount, maxDrop);

    let x, y;
    if (!coords || (coords.x === 255 && coords.y === 255)) {
        x = char.x;
        y = char.y;
    } else {
        x = coords.x;
        y = coords.y;
    }

    invItem.amount -= dropAmount;
    if (invItem.amount <= 0) {
        char.inventory = char.inventory.filter((i) => i.item_id !== itemId);
    }
    client.server.db.setInventoryItem(char.id, itemId, invItem.amount || 0);

    const map = client.server.mapManager.get(char.mapId);
    let uid = 0;
    if (map) uid = map.addGroundItem(itemId, dropAmount, x, y, client.id);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Drop);
    writer.addByte(PacketFamily.Item);
    writer.addShort(itemId);
    writer.addThree(dropAmount);
    writer.addInt(invItem.amount || 0);
    writer.addShort(uid);
    writer.addChar(x);
    writer.addChar(y);
    writer.addChar(char.weight);
    writer.addChar(char.maxWeight);
    client.send(writer);
    Logger.dim('WORLD', `${char.name} dropped ${dropAmount}x item ${itemId}`);
}

/**
 * Item_Junk — Player deletes an item.
 */
function Item_Junk(client, reader) {
    if (!client.character) return;

    const packet = ItemJunkClientPacket.deserialize(reader);
    const itemId = packet.item.id;
    const amount = packet.item.amount;
    if (amount <= 0) return;

    const char = client.character;
    const invItem = char.inventory.find((i) => i.item_id === itemId);
    if (!invItem || invItem.amount < amount) return;

    const junkAmount = Math.min(amount, invItem.amount);
    invItem.amount -= junkAmount;
    if (invItem.amount <= 0) {
        char.inventory = char.inventory.filter((i) => i.item_id !== itemId);
    }
    client.server.db.setInventoryItem(char.id, itemId, invItem.amount || 0);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Junk);
    writer.addByte(PacketFamily.Item);
    writer.addShort(itemId);
    writer.addThree(junkAmount);
    writer.addInt(invItem.amount || 0);
    writer.addChar(char.weight);
    writer.addChar(char.maxWeight);
    client.send(writer);
    Logger.dim('WORLD', `${char.name} junked ${junkAmount}x item ${itemId}`);
}

/**
 * Item_Get — Player picks up an item from the ground.
 */
function Item_Get(client, reader) {
    if (!client.character) return;

    const packet = ItemGetClientPacket.deserialize(reader);
    const uid = packet.itemIndex;

    const char = client.character;
    const map = client.server.mapManager.get(char.mapId);
    if (!map) return;

    const item = map.getGroundItemByUid(uid);
    if (!item) return;

    const distance = Math.abs(item.x - char.x) + Math.abs(item.y - char.y);
    const maxDistance = client.server.config.limits.dropDistance || 2;
    if (distance > maxDistance) return;

    const existing = char.inventory.find((i) => i.item_id === item.itemId);
    if (existing) {
        existing.amount += item.amount;
    } else {
        char.inventory.push({ item_id: item.itemId, amount: item.amount });
    }

    const totalAmount = existing ? existing.amount : item.amount;
    client.server.db.setInventoryItem(char.id, item.itemId, totalAmount);
    map.removeGroundItem(uid);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Get);
    writer.addByte(PacketFamily.Item);
    writer.addShort(uid);
    writer.addShort(item.itemId);
    writer.addThree(item.amount);
    writer.addChar(char.weight);
    writer.addChar(char.maxWeight);
    client.send(writer);
    Logger.dim('WORLD', `${char.name} picked up ${item.amount}x item ${item.itemId}`);
}

PacketHandler.instance.register(PacketFamily.Item, PacketAction.Use, Item_Use, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Item, PacketAction.Drop, Item_Drop, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Item, PacketAction.Junk, Item_Junk, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Item, PacketAction.Get, Item_Get, 'playing', 0.5);
