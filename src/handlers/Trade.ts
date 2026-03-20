import { Logger } from '../utils/Logger.js';
import {
    PacketFamily,
    PacketAction,
    EoReader,
    EoWriter,
} from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

/** Active trade session between two players. */
interface TradeSession {
    partner: EOClient;
    myOffer: { itemId: number; amount: number }[];
    partnerOffer: { itemId: number; amount: number }[];
    myAgreed: boolean;
    partnerAgreed: boolean;
}

/**
 * Trade_Request — Player requests a trade with another player.
 */
function Trade_Request(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    reader.getByte();
    const targetId = reader.getShort();

    const target = client.server.clients.get(targetId);
    if (!target || target.state !== ClientState.Playing || !target.character) return;
    if (target.character.mapId !== client.character.mapId) return;

    // Store pending trade request
    (client as any).pendingTradeTarget = targetId;

    // Send trade request to target
    const writer = new EoWriter();
    writer.addByte(PacketAction.Request);
    writer.addByte(PacketFamily.Trade);
    writer.addChar(138);
    writer.addShort(client.id);
    writer.addString(client.character.name);
    target.send(writer);

    Logger.dim('TRADE', `${client.character.name} requested trade with ${target.character.name}`);
}

/**
 * Trade_Accept — Target accepts a trade request.
 */
function Trade_Accept(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    reader.getByte();
    const requesterId = reader.getShort();

    const requester = client.server.clients.get(requesterId);
    if (!requester || requester.state !== ClientState.Playing || !requester.character) return;

    // Create trade sessions on both clients
    const session1: TradeSession = {
        partner: client,
        myOffer: [],
        partnerOffer: [],
        myAgreed: false,
        partnerAgreed: false,
    };

    const session2: TradeSession = {
        partner: requester,
        myOffer: [],
        partnerOffer: [],
        myAgreed: false,
        partnerAgreed: false,
    };

    // Link offers
    session1.partnerOffer = session2.myOffer;
    session2.partnerOffer = session1.myOffer;

    (requester as any).tradeSession = session1;
    (client as any).tradeSession = session2;

    // Notify both sides trade is open
    const writerToRequester = new EoWriter();
    writerToRequester.addByte(PacketAction.Open);
    writerToRequester.addByte(PacketFamily.Trade);
    writerToRequester.addShort(client.id);
    writerToRequester.addString(client.character.name);
    writerToRequester.addByte(255);
    writerToRequester.addShort(requester.id);
    writerToRequester.addString(requester.character.name);
    requester.send(writerToRequester);

    const writerToAccepter = new EoWriter();
    writerToAccepter.addByte(PacketAction.Open);
    writerToAccepter.addByte(PacketFamily.Trade);
    writerToAccepter.addShort(requester.id);
    writerToAccepter.addString(requester.character.name);
    writerToAccepter.addByte(255);
    writerToAccepter.addShort(client.id);
    writerToAccepter.addString(client.character.name);
    client.send(writerToAccepter);

    Logger.log('TRADE', `Trade opened between ${requester.character.name} and ${client.character.name}`);
}

/**
 * Trade_Close — Player closes the trade window.
 */
function Trade_Close(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const session = (client as any).tradeSession as TradeSession | undefined;
    if (!session) return;

    // Notify partner
    const closeWriter = new EoWriter();
    closeWriter.addByte(PacketAction.Close);
    closeWriter.addByte(PacketFamily.Trade);
    closeWriter.addShort(client.id);
    session.partner.send(closeWriter);

    // Clear sessions
    (session.partner as any).tradeSession = undefined;
    (client as any).tradeSession = undefined;

    Logger.dim('TRADE', `${client.character.name} cancelled trade`);
}

/**
 * Trade_Add — Player adds an item to the trade.
 */
function Trade_Add(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const itemId = reader.getShort();
    const amount = reader.getInt();

    const session = (client as any).tradeSession as TradeSession | undefined;
    if (!session) return;

    const char = client.character;

    // Validate item in inventory
    const invItem = char.inventory.find((i: any) => i.item_id === itemId);
    if (!invItem || invItem.amount < amount) return;

    // Add/update offer
    const existing = session.myOffer.find(o => o.itemId === itemId);
    if (existing) {
        existing.amount = amount;
    } else {
        session.myOffer.push({ itemId, amount });
    }

    // Reset agreement (changing offer un-agrees both)
    session.myAgreed = false;
    session.partnerAgreed = false;

    // Send updated offer to both
    sendTradeUpdate(client, session);
    sendTradeUpdate(session.partner, (session.partner as any).tradeSession);
}

/**
 * Trade_Agree — Player confirms the trade.
 */
function Trade_Agree(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const agree = reader.getChar();

    const session = (client as any).tradeSession as TradeSession | undefined;
    if (!session) return;

    session.myAgreed = agree === 1;

    // Check if both agreed — execute trade
    const partnerSession = (session.partner as any).tradeSession as TradeSession | undefined;
    if (session.myAgreed && partnerSession?.myAgreed) {
        executeTrade(client, session.partner, session.myOffer, session.partnerOffer);
    } else {
        // Send agree status to both
        sendTradeUpdate(client, session);
        sendTradeUpdate(session.partner, partnerSession);
    }
}

/**
 * Execute a completed trade — swap items between players.
 */
function executeTrade(
    player1: EOClient, player2: EOClient,
    offer1: { itemId: number; amount: number }[],
    offer2: { itemId: number; amount: number }[],
): void {
    const char1 = player1.character;
    const char2 = player2.character;
    if (!char1 || !char2) return;

    // Remove offer1 items from player1, add to player2
    for (const item of offer1) {
        removeInventoryItem(player1, item.itemId, item.amount);
        addInventoryItem(player2, item.itemId, item.amount);
    }

    // Remove offer2 items from player2, add to player1
    for (const item of offer2) {
        removeInventoryItem(player2, item.itemId, item.amount);
        addInventoryItem(player1, item.itemId, item.amount);
    }

    // Send trade complete to both
    const writer1 = new EoWriter();
    writer1.addByte(PacketAction.Use);
    writer1.addByte(PacketFamily.Trade);
    writer1.addShort(player2.id);
    player1.send(writer1);

    const writer2 = new EoWriter();
    writer2.addByte(PacketAction.Use);
    writer2.addByte(PacketFamily.Trade);
    writer2.addShort(player1.id);
    player2.send(writer2);

    // Clear sessions
    (player1 as any).tradeSession = undefined;
    (player2 as any).tradeSession = undefined;

    Logger.ok('TRADE', `Trade completed between ${char1.name} and ${char2.name}`);
}

function removeInventoryItem(client: EOClient, itemId: number, amount: number): void {
    const char = client.character;
    if (!char) return;
    const inv = char.inventory.find((i: any) => i.item_id === itemId);
    if (!inv) return;
    inv.amount -= amount;
    if (inv.amount <= 0) {
        char.inventory = char.inventory.filter((i: any) => i.item_id !== itemId);
    }
    client.server.db.setInventoryItem(char.id, itemId, inv.amount || 0);
}

function addInventoryItem(client: EOClient, itemId: number, amount: number): void {
    const char = client.character;
    if (!char) return;
    const inv = char.inventory.find((i: any) => i.item_id === itemId);
    if (inv) {
        inv.amount += amount;
    } else {
        char.inventory.push({ item_id: itemId, amount });
    }
    client.server.db.setInventoryItem(char.id, itemId, inv ? inv.amount : amount);
}

function sendTradeUpdate(client: EOClient, session: TradeSession | undefined): void {
    if (!session) return;
    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Trade);
    writer.addShort(client.id);

    // My offer
    for (const item of session.myOffer) {
        writer.addShort(item.itemId);
        writer.addInt(item.amount);
    }
    writer.addByte(255);

    // Partner offer
    for (const item of session.partnerOffer) {
        writer.addShort(item.itemId);
        writer.addInt(item.amount);
    }
    writer.addByte(255);

    client.send(writer);
}

/**
 * Trade_Remove — Player removes an item from the trade offer.
 * etheos: reader.GetShort() = item id
 */
function Trade_Remove(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const itemId = reader.getShort();

    const session = (client as any).tradeSession as TradeSession | undefined;
    if (!session) return;

    // Remove item from offer
    const idx = session.myOffer.findIndex(o => o.itemId === itemId);
    if (idx === -1) return;
    session.myOffer.splice(idx, 1);

    // Reset agreement
    session.myAgreed = false;
    session.partnerAgreed = false;

    // Send updated offer to both
    sendTradeUpdate(client, session);
    sendTradeUpdate(session.partner, (session.partner as any).tradeSession);
}

// Register handlers
PacketHandler.instance.register(PacketFamily.Trade, PacketAction.Request, Trade_Request, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Trade, PacketAction.Accept, Trade_Accept, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Trade, PacketAction.Remove, Trade_Remove, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Trade, PacketAction.Close, Trade_Close, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Trade, PacketAction.Add, Trade_Add, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Trade, PacketAction.Agree, Trade_Agree, 'playing', 0);
