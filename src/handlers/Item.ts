import { Logger } from '../utils/Logger.js';
import {
    PacketFamily,
    PacketAction,
    EoReader,
    EoWriter,
} from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

/**
 * Item_Use — Player uses an item from inventory.
 * Delegates to type-specific logic (heal, scroll, etc.).
 *
 * Reference: etheos src/handlers/Item.cpp — Item_Use
 */
function Item_Use(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const itemId = reader.getShort();
    const char = client.character;

    // Find item in inventory
    const invItem = char.inventory.find((i: any) => i.item_id === itemId);
    if (!invItem || invItem.amount < 1) return;

    // Get item data from pub files
    const itemData = client.server.gameData.getItem(itemId);
    if (!itemData) return;

    // TODO: Implement type-specific item use (Heal, HairDye, ExpReward, SkillReward, etc.)
    Logger.dim('WORLD', `${char.name} used item ${itemId}`);
}

/**
 * Item_Drop — Player drops an item on the ground.
 *
 * etheos: PACKET_ITEM, PACKET_DROP
 * Read: GetShort(id), (if remaining==5: GetThree(amount) else GetInt(amount)),
 *       GetByte(x?), GetByte(y?)
 * Reply: AddShort(id), AddThree(amount), AddInt(remaining),
 *        AddShort(uid), AddChar(x), AddChar(y),
 *        AddChar(weight), AddChar(maxweight)
 */
function Item_Drop(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const itemId = reader.getShort();
    // etheos: if remaining == 5 → GetThree, else GetInt
    let amount: number;
    if (reader.remaining === 5) {
        amount = reader.getThree();
    } else {
        amount = reader.getInt();
    }
    const rawX = reader.getByte();
    const rawY = reader.getByte();

    const char = client.character;
    const invItem = char.inventory.find((i: any) => i.item_id === itemId);
    if (!invItem || invItem.amount < amount || amount <= 0) return;

    const maxDrop = client.server.config.limits.maxDrop || 1000000000;
    const dropAmount = Math.min(amount, invItem.amount, maxDrop);

    // Determine drop position
    let x: number, y: number;
    if (rawX === 255 && rawY === 255) {
        x = char.x;
        y = char.y;
    } else {
        x = rawX;
        y = rawY;
    }

    // Remove from inventory
    invItem.amount -= dropAmount;
    if (invItem.amount <= 0) {
        char.inventory = char.inventory.filter((i: any) => i.item_id !== itemId);
    }

    // Save to DB
    client.server.db.setInventoryItem(char.id, itemId, invItem.amount || 0);

    // Add to map ground items
    const map = client.server.mapManager.get(char.mapId);
    let uid = 0;
    if (map) {
        uid = map.addGroundItem(itemId, dropAmount, x, y, client.id);
    }

    // etheos reply: ITEM:DROP
    const writer = new EoWriter();
    writer.addByte(PacketAction.Drop);
    writer.addByte(PacketFamily.Item);
    writer.addShort(itemId);
    writer.addThree(dropAmount);
    writer.addInt(invItem.amount || 0); // remaining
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
 *
 * etheos: PACKET_ITEM, PACKET_JUNK
 * Read: GetShort(id), GetInt(amount)
 * Reply: AddShort(id), AddThree(amount), AddInt(remaining),
 *        AddChar(weight), AddChar(maxweight)
 */
function Item_Junk(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const itemId = reader.getShort();
    const amount = reader.getInt();

    if (amount <= 0) return;

    const char = client.character;
    const invItem = char.inventory.find((i: any) => i.item_id === itemId);
    if (!invItem || invItem.amount < amount) return;

    const junkAmount = Math.min(amount, invItem.amount);
    invItem.amount -= junkAmount;
    if (invItem.amount <= 0) {
        char.inventory = char.inventory.filter((i: any) => i.item_id !== itemId);
    }

    client.server.db.setInventoryItem(char.id, itemId, invItem.amount || 0);

    // etheos reply: ITEM:JUNK
    const writer = new EoWriter();
    writer.addByte(PacketAction.Junk);
    writer.addByte(PacketFamily.Item);
    writer.addShort(itemId);
    writer.addThree(junkAmount);
    writer.addInt(invItem.amount || 0); // remaining
    writer.addChar(char.weight);
    writer.addChar(char.maxWeight);
    client.send(writer);

    Logger.dim('WORLD', `${char.name} junked ${junkAmount}x item ${itemId}`);
}

/**
 * Item_Get — Player picks up an item from the ground.
 *
 * etheos: PACKET_ITEM, PACKET_GET
 * Read: GetShort(uid)
 * Reply: AddShort(uid), AddShort(itemId), AddThree(taken),
 *        AddChar(weight), AddChar(maxweight)
 */
function Item_Get(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const uid = reader.getShort(); // ground item UID
    const char = client.character;

    const map = client.server.mapManager.get(char.mapId);
    if (!map) return;

    // Find ground item by UID
    const item = map.getGroundItemByUid(uid);
    if (!item) return;

    // Validate distance (etheos: DropDistance config)
    const distance = Math.abs(item.x - char.x) + Math.abs(item.y - char.y);
    const maxDistance = client.server.config.limits.dropDistance || 2;
    if (distance > maxDistance) return;

    // Check owner protection (only owner can pick up for a period)
    // TODO: implement unprotecttime check

    // Add to inventory
    const existing = char.inventory.find((i: any) => i.item_id === item.itemId);
    if (existing) {
        existing.amount += item.amount;
    } else {
        char.inventory.push({ item_id: item.itemId, amount: item.amount });
    }

    // Save to DB
    const totalAmount = existing ? existing.amount : item.amount;
    client.server.db.setInventoryItem(char.id, item.itemId, totalAmount);

    // Remove from map
    map.removeGroundItem(uid);

    // etheos reply: ITEM:GET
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

// Register handlers
PacketHandler.instance.register(PacketFamily.Item, PacketAction.Use, Item_Use, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Item, PacketAction.Drop, Item_Drop, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Item, PacketAction.Junk, Item_Junk, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Item, PacketAction.Get, Item_Get, 'playing', 0.5);
