import { Logger } from '../utils/Logger.js';
import { PacketFamily, PacketAction, EoWriter, ShopOpenClientPacket, ShopBuyClientPacket, ShopSellClientPacket, ShopCreateClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';

const GOLD_ITEM_ID = 1;

function getShopForNpc(client, npcId) {
    const enfData = client.server.gameData.getNpc(npcId);
    if (!enfData) return undefined;
    const vendorId = enfData.behaviorId;
    return client.server.configLoader.shops.get(vendorId);
}

function Shop_Open(client, reader) {
    if (!client.character) return;

    const packet = ShopOpenClientPacket.deserialize(reader);
    const npcIndex = packet.npcIndex;

    const mapInst = client.server.mapManager.get(client.character.mapId);
    if (!mapInst) return;
    const npc = mapInst.npcs[npcIndex];
    if (!npc || !npc.alive) return;

    const dx = Math.abs(client.character.x - npc.x);
    const dy = Math.abs(client.character.y - npc.y);
    if (dx + dy > 2) return;

    const shop = getShopForNpc(client, npc.id);
    if (!shop) { Logger.dim('SHOP', `No config for NPC ${npc.id}`); return; }

    client.activeShopNpcId = npc.id;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.Shop);
    writer.addShort(npcIndex);
    writer.addString(shop.name); writer.addByte(255);
    for (const trade of shop.trades) {
        writer.addShort(trade.itemId);
        writer.addInt(trade.buyPrice);
        writer.addInt(trade.sellPrice);
        writer.addChar(0);
    }
    writer.addByte(255);
    for (const craft of shop.crafts) {
        writer.addShort(craft.itemId);
        for (let i = 0; i < 4; i++) {
            if (i < craft.ingredients.length) {
                writer.addShort(craft.ingredients[i].itemId);
                writer.addChar(craft.ingredients[i].amount);
            } else {
                writer.addShort(0); writer.addChar(0);
            }
        }
    }
    writer.addByte(255);
    client.send(writer);
    Logger.dim('SHOP', `${client.character.name} opened ${shop.name}`);
}

function Shop_Buy(client, reader) {
    if (!client.character) return;

    const packet = ShopBuyClientPacket.deserialize(reader);
    const itemId = packet.buyItem.id;
    const amount = packet.buyItem.amount;
    const npcId = client.activeShopNpcId;
    if (!npcId) return;

    const shop = getShopForNpc(client, npcId);
    if (!shop) return;
    const trade = shop.trades.find(t => t.itemId === itemId);
    if (!trade || trade.buyPrice <= 0) return;

    const char = client.character;
    const totalCost = trade.buyPrice * amount;
    const gold = char.inventory.find((i) => i.item_id === GOLD_ITEM_ID);
    if (!gold || gold.amount < totalCost) return;

    gold.amount -= totalCost;
    if (gold.amount <= 0) char.inventory = char.inventory.filter((i) => i.item_id !== GOLD_ITEM_ID);
    client.server.db.setInventoryItem(char.id, GOLD_ITEM_ID, gold.amount || 0);

    const existing = char.inventory.find((i) => i.item_id === itemId);
    if (existing) { existing.amount += amount; }
    else { char.inventory.push({ item_id: itemId, amount }); }
    client.server.db.setInventoryItem(char.id, itemId, existing ? existing.amount : amount);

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

function Shop_Sell(client, reader) {
    if (!client.character) return;

    const packet = ShopSellClientPacket.deserialize(reader);
    const itemId = packet.sellItem.id;
    const amount = packet.sellItem.amount;
    const npcId = client.activeShopNpcId;
    if (!npcId) return;

    const shop = getShopForNpc(client, npcId);
    if (!shop) return;
    const trade = shop.trades.find(t => t.itemId === itemId);
    if (!trade || trade.sellPrice <= 0) return;

    const char = client.character;
    const invItem = char.inventory.find((i) => i.item_id === itemId);
    if (!invItem || invItem.amount < amount) return;

    invItem.amount -= amount;
    if (invItem.amount <= 0) char.inventory = char.inventory.filter((i) => i.item_id !== itemId);
    client.server.db.setInventoryItem(char.id, itemId, invItem.amount || 0);

    const goldEarned = trade.sellPrice * amount;
    const gold = char.inventory.find((i) => i.item_id === GOLD_ITEM_ID);
    if (gold) { gold.amount += goldEarned; }
    else { char.inventory.push({ item_id: GOLD_ITEM_ID, amount: goldEarned }); }
    client.server.db.setInventoryItem(char.id, GOLD_ITEM_ID, gold ? gold.amount : goldEarned);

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

function Shop_Create(client, reader) {
    if (!client.character) return;

    const packet = ShopCreateClientPacket.deserialize(reader);
    const itemId = packet.craftItemId;
    const npcId = client.activeShopNpcId;
    if (!npcId) return;

    const shop = getShopForNpc(client, npcId);
    if (!shop) return;
    const craft = shop.crafts.find(c => c.itemId === itemId);
    if (!craft) return;

    const char = client.character;
    for (const ingredient of craft.ingredients) {
        if (ingredient.itemId === 0) continue;
        const invItem = char.inventory.find((i) => i.item_id === ingredient.itemId);
        if (!invItem || invItem.amount < ingredient.amount) return;
    }
    for (const ingredient of craft.ingredients) {
        if (ingredient.itemId === 0) continue;
        const invItem = char.inventory.find((i) => i.item_id === ingredient.itemId);
        if (invItem) {
            invItem.amount -= ingredient.amount;
            if (invItem.amount <= 0) char.inventory = char.inventory.filter((i) => i.item_id !== ingredient.itemId);
            client.server.db.setInventoryItem(char.id, ingredient.itemId, invItem.amount || 0);
        }
    }

    const existing = char.inventory.find((i) => i.item_id === itemId);
    if (existing) { existing.amount++; }
    else { char.inventory.push({ item_id: itemId, amount: 1 }); }
    client.server.db.setInventoryItem(char.id, itemId, existing ? existing.amount : 1);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Create);
    writer.addByte(PacketFamily.Shop);
    writer.addShort(itemId);
    writer.addChar(char.weight);
    writer.addChar(char.maxWeight);
    for (const ingredient of craft.ingredients) {
        if (ingredient.itemId === 0) { writer.addShort(0); writer.addInt(0); continue; }
        const invItem = char.inventory.find((i) => i.item_id === ingredient.itemId);
        writer.addShort(ingredient.itemId);
        writer.addInt(invItem?.amount || 0);
    }
    client.send(writer);
    Logger.log('SHOP', `${char.name} crafted item ${itemId}`);
}

PacketHandler.instance.register(PacketFamily.Shop, PacketAction.Open, Shop_Open, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Shop, PacketAction.Buy, Shop_Buy, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Shop, PacketAction.Sell, Shop_Sell, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Shop, PacketAction.Create, Shop_Create, 'playing', 1.0);
