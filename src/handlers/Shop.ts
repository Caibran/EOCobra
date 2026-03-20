import { Logger } from '../utils/Logger.js';
import {
    PacketFamily,
    PacketAction,
    EoReader,
    EoWriter,
} from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';
import type { ShopEntry } from '../game/ConfigLoader.js';

const GOLD_ITEM_ID = 1;

/**
 * Find shop data for an NPC by its vendor ID.
 */
function getShopForNpc(client: EOClient, npcId: number): ShopEntry | undefined {
    const enfData = client.server.gameData.getNpc(npcId);
    if (!enfData) return undefined;
    const vendorId = enfData.behaviorId;
    return client.server.configLoader.shops.get(vendorId);
}

/**
 * Shop_Open — Player interacts with a shop NPC.
 * Sends shop trade list and craft list from JSON shop config.
 */
function Shop_Open(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const npcIndex = reader.getShort();

    // Find the NPC on the map
    const mapInst = client.server.mapManager.get(client.character.mapId);
    if (!mapInst) return;

    const npc = mapInst.npcs[npcIndex];
    if (!npc || !npc.alive) return;

    // Distance check (must be within 2 tiles)
    const dx = Math.abs(client.character.x - npc.x);
    const dy = Math.abs(client.character.y - npc.y);
    if (dx + dy > 2) return;

    const shop = getShopForNpc(client, npc.id);
    if (!shop) {
        Logger.dim('SHOP', `No config for NPC ${npc.id}`);
        return;
    }

    // Store active shop on client for buy/sell validation
    (client as any).activeShopNpcId = npc.id;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.Shop);
    writer.addShort(npcIndex);

    // Shop name
    writer.addString(shop.name);
    writer.addByte(255);

    // Trade items
    for (const trade of shop.trades) {
        writer.addShort(trade.itemId);
        writer.addInt(trade.buyPrice);
        writer.addInt(trade.sellPrice);
        writer.addChar(0); // max buy amount (0 = unlimited)
    }
    writer.addByte(255);

    // Craft items
    for (const craft of shop.crafts) {
        writer.addShort(craft.itemId);
        for (let i = 0; i < 4; i++) {
            if (i < craft.ingredients.length) {
                writer.addShort(craft.ingredients[i].itemId);
                writer.addChar(craft.ingredients[i].amount);
            } else {
                writer.addShort(0);
                writer.addChar(0);
            }
        }
    }
    writer.addByte(255);

    client.send(writer);
    Logger.dim('SHOP', `${client.character.name} opened ${shop.name}`);
}

/**
 * Shop_Buy — Player buys an item from the shop.
 */
function Shop_Buy(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const itemId = reader.getShort();
    const amount = reader.getInt();

    const npcId = (client as any).activeShopNpcId;
    if (!npcId) return;

    const shop = getShopForNpc(client, npcId);
    if (!shop) return;

    const trade = shop.trades.find(t => t.itemId === itemId);
    if (!trade || trade.buyPrice <= 0) return;

    const char = client.character;
    const totalCost = trade.buyPrice * amount;

    // Check gold
    const gold = char.inventory.find((i: any) => i.item_id === GOLD_ITEM_ID);
    if (!gold || gold.amount < totalCost) return;

    // Deduct gold
    gold.amount -= totalCost;
    if (gold.amount <= 0) {
        char.inventory = char.inventory.filter((i: any) => i.item_id !== GOLD_ITEM_ID);
    }
    client.server.db.setInventoryItem(char.id, GOLD_ITEM_ID, gold.amount || 0);

    // Add item to inventory
    const existing = char.inventory.find((i: any) => i.item_id === itemId);
    if (existing) {
        existing.amount += amount;
    } else {
        char.inventory.push({ item_id: itemId, amount });
    }
    client.server.db.setInventoryItem(char.id, itemId, existing ? existing.amount : amount);

    // Send buy confirmation
    const writer = new EoWriter();
    writer.addByte(PacketAction.Buy);
    writer.addByte(PacketFamily.Shop);
    writer.addInt(gold.amount || 0);
    writer.addShort(itemId);
    writer.addInt(existing ? existing.amount : amount);
    writer.addChar(char.weight);
    writer.addChar(char.maxWeight);
    client.send(writer);

    Logger.log('SHOP', `${char.name} bought ${amount}x item ${itemId} for ${totalCost}g`);
}

/**
 * Shop_Sell — Player sells an item to the shop.
 */
function Shop_Sell(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const itemId = reader.getShort();
    const amount = reader.getInt();

    const npcId = (client as any).activeShopNpcId;
    if (!npcId) return;

    const shop = getShopForNpc(client, npcId);
    if (!shop) return;

    const trade = shop.trades.find(t => t.itemId === itemId);
    if (!trade || trade.sellPrice <= 0) return;

    const char = client.character;
    const invItem = char.inventory.find((i: any) => i.item_id === itemId);
    if (!invItem || invItem.amount < amount) return;

    // Remove items
    invItem.amount -= amount;
    if (invItem.amount <= 0) {
        char.inventory = char.inventory.filter((i: any) => i.item_id !== itemId);
    }
    client.server.db.setInventoryItem(char.id, itemId, invItem.amount || 0);

    // Add gold
    const goldEarned = trade.sellPrice * amount;
    const gold = char.inventory.find((i: any) => i.item_id === GOLD_ITEM_ID);
    if (gold) {
        gold.amount += goldEarned;
    } else {
        char.inventory.push({ item_id: GOLD_ITEM_ID, amount: goldEarned });
    }
    client.server.db.setInventoryItem(char.id, GOLD_ITEM_ID, gold ? gold.amount : goldEarned);

    // Send sell confirmation
    const writer = new EoWriter();
    writer.addByte(PacketAction.Sell);
    writer.addByte(PacketFamily.Shop);
    writer.addInt(invItem.amount || 0);
    writer.addShort(itemId);
    writer.addInt(gold ? gold.amount : goldEarned);
    writer.addChar(char.weight);
    writer.addChar(char.maxWeight);
    client.send(writer);

    Logger.log('SHOP', `${char.name} sold ${amount}x item ${itemId} for ${goldEarned}g`);
}

/**
 * Shop_Create — Player crafts an item.
 */
function Shop_Create(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const itemId = reader.getShort();

    const npcId = (client as any).activeShopNpcId;
    if (!npcId) return;

    const shop = getShopForNpc(client, npcId);
    if (!shop) return;

    const craft = shop.crafts.find(c => c.itemId === itemId);
    if (!craft) return;

    const char = client.character;

    // Check all ingredients
    for (const ingredient of craft.ingredients) {
        if (ingredient.itemId === 0) continue;
        const invItem = char.inventory.find((i: any) => i.item_id === ingredient.itemId);
        if (!invItem || invItem.amount < ingredient.amount) return;
    }

    // Remove ingredients
    for (const ingredient of craft.ingredients) {
        if (ingredient.itemId === 0) continue;
        const invItem = char.inventory.find((i: any) => i.item_id === ingredient.itemId);
        if (invItem) {
            invItem.amount -= ingredient.amount;
            if (invItem.amount <= 0) {
                char.inventory = char.inventory.filter((i: any) => i.item_id !== ingredient.itemId);
            }
            client.server.db.setInventoryItem(char.id, ingredient.itemId, invItem.amount || 0);
        }
    }

    // Add crafted item
    const existing = char.inventory.find((i: any) => i.item_id === itemId);
    if (existing) {
        existing.amount++;
    } else {
        char.inventory.push({ item_id: itemId, amount: 1 });
    }
    client.server.db.setInventoryItem(char.id, itemId, existing ? existing.amount : 1);

    // Send craft confirmation
    const writer = new EoWriter();
    writer.addByte(PacketAction.Create);
    writer.addByte(PacketFamily.Shop);
    writer.addShort(itemId);
    writer.addChar(char.weight);
    writer.addChar(char.maxWeight);

    // Updated ingredient amounts
    for (const ingredient of craft.ingredients) {
        if (ingredient.itemId === 0) { writer.addShort(0); writer.addInt(0); continue; }
        const invItem = char.inventory.find((i: any) => i.item_id === ingredient.itemId);
        writer.addShort(ingredient.itemId);
        writer.addInt(invItem?.amount || 0);
    }

    client.send(writer);
    Logger.log('SHOP', `${char.name} crafted item ${itemId}`);
}

// Register handlers
PacketHandler.instance.register(PacketFamily.Shop, PacketAction.Open, Shop_Open, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Shop, PacketAction.Buy, Shop_Buy, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Shop, PacketAction.Sell, Shop_Sell, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Shop, PacketAction.Create, Shop_Create, 'playing', 1.0);
