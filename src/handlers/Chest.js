import { PacketFamily, PacketAction, EoWriter, ChestOpenClientPacket, ChestAddClientPacket, ChestTakeClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';

function Chest_Open(client, reader) {
    if (!client.character) return;

    const packet = ChestOpenClientPacket.deserialize(reader);
    const x = packet.coords.x;
    const y = packet.coords.y;
    const char = client.character;
    if (Math.abs(char.x - x) + Math.abs(char.y - y) > 1) return;

    const map = client.server.mapManager.get(char.mapId);
    if (!map) return;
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

function Chest_Add(client, reader) {
    if (!client.character) return;

    const packet = ChestAddClientPacket.deserialize(reader);
    const x = packet.coords.x;
    const y = packet.coords.y;
    const itemId = packet.addItem.id;
    const amount = packet.addItem.amount;
    if (amount <= 0) return;

    const char = client.character;
    if (Math.abs(char.x - x) + Math.abs(char.y - y) > 1) return;

    const map = client.server.mapManager.get(char.mapId);
    if (!map) return;
    if (!map.isChestTile(x, y)) return;

    const invItem = char.inventory.find((i) => i.item_id === itemId);
    if (!invItem || invItem.amount < amount) return;

    const extra = client.server.configLoader.extra;
    const chestItems = map.getChestAt(x, y);
    if (chestItems.length >= extra.chestSlots) return;

    map.addChestItem(x, y, itemId, amount);
    invItem.amount -= amount;
    if (invItem.amount <= 0) char.inventory = char.inventory.filter((i) => i.item_id !== itemId);
    client.server.db.setInventoryItem(char.id, itemId, invItem.amount || 0);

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

function Chest_Take(client, reader) {
    if (!client.character) return;

    const packet = ChestTakeClientPacket.deserialize(reader);
    const x = packet.coords.x;
    const y = packet.coords.y;
    const itemId = packet.takeItemId;
    const char = client.character;
    if (Math.abs(char.x - x) + Math.abs(char.y - y) > 1) return;

    const map = client.server.mapManager.get(char.mapId);
    if (!map) return;
    if (!map.isChestTile(x, y)) return;

    const taken = map.takeChestItem(x, y, itemId);
    if (!taken) return;

    const invItem = char.inventory.find((i) => i.item_id === itemId);
    if (invItem) { invItem.amount += taken.amount; }
    else { char.inventory.push({ item_id: itemId, amount: taken.amount }); }
    const totalInv = invItem ? invItem.amount : taken.amount;
    client.server.db.setInventoryItem(char.id, itemId, totalInv);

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
