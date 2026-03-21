import { Logger } from '../utils/Logger.js';
import { PacketFamily, PacketAction, EoWriter, TradeRequestClientPacket, TradeAcceptClientPacket, TradeCloseClientPacket, TradeAddClientPacket, TradeAgreeClientPacket, TradeRemoveClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';

function Trade_Request(client, reader) {
    if (!client.character) return;

    const packet = TradeRequestClientPacket.deserialize(reader);
    const targetId = packet.playerId;
    const target = client.server.clients.get(targetId);
    if (!target || target.state !== ClientState.Playing || !target.character) return;
    if (target.character.mapId !== client.character.mapId) return;

    client.pendingTradeTarget = targetId;
    const writer = new EoWriter();
    writer.addByte(PacketAction.Request);
    writer.addByte(PacketFamily.Trade);
    writer.addChar(138);
    writer.addShort(client.id);
    writer.addString(client.character.name);
    target.send(writer);
    Logger.dim('TRADE', `${client.character.name} requested trade with ${target.character.name}`);
}

function Trade_Accept(client, reader) {
    if (!client.character) return;

    const packet = TradeAcceptClientPacket.deserialize(reader);
    const requesterId = packet.playerId;
    const requester = client.server.clients.get(requesterId);
    if (!requester || requester.state !== ClientState.Playing || !requester.character) return;

    const session1 = { partner: client, myOffer: [], partnerOffer: [], myAgreed: false, partnerAgreed: false };
    const session2 = { partner: requester, myOffer: [], partnerOffer: [], myAgreed: false, partnerAgreed: false };
    session1.partnerOffer = session2.myOffer;
    session2.partnerOffer = session1.myOffer;
    requester.tradeSession = session1;
    client.tradeSession = session2;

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

function Trade_Close(client, reader) {
    if (!client.character) return;
    TradeCloseClientPacket.deserialize(reader);
    const session = client.tradeSession;
    if (!session) return;
    const closeWriter = new EoWriter();
    closeWriter.addByte(PacketAction.Close);
    closeWriter.addByte(PacketFamily.Trade);
    closeWriter.addShort(client.id);
    session.partner.send(closeWriter);
    session.partner.tradeSession = undefined;
    client.tradeSession = undefined;
    Logger.dim('TRADE', `${client.character.name} cancelled trade`);
}

function Trade_Add(client, reader) {
    if (!client.character) return;

    const packet = TradeAddClientPacket.deserialize(reader);
    const itemId = packet.addItem.id;
    const amount = packet.addItem.amount;
    const session = client.tradeSession;
    if (!session) return;
    const char = client.character;
    const invItem = char.inventory.find((i) => i.item_id === itemId);
    if (!invItem || invItem.amount < amount) return;

    const existing = session.myOffer.find(o => o.itemId === itemId);
    if (existing) { existing.amount = amount; }
    else { session.myOffer.push({ itemId, amount }); }

    session.myAgreed = false;
    session.partnerAgreed = false;
    sendTradeUpdate(client, session);
    sendTradeUpdate(session.partner, session.partner.tradeSession);
}

function Trade_Agree(client, reader) {
    if (!client.character) return;

    const packet = TradeAgreeClientPacket.deserialize(reader);
    const agree = packet.agree;
    const session = client.tradeSession;
    if (!session) return;

    session.myAgreed = agree === true;
    const partnerSession = session.partner.tradeSession;
    if (session.myAgreed && partnerSession?.myAgreed) {
        executeTrade(client, session.partner, session.myOffer, session.partnerOffer);
    } else {
        sendTradeUpdate(client, session);
        sendTradeUpdate(session.partner, partnerSession);
    }
}

function executeTrade(player1, player2, offer1, offer2) {
    const char1 = player1.character;
    const char2 = player2.character;
    if (!char1 || !char2) return;
    for (const item of offer1) { removeInventoryItem(player1, item.itemId, item.amount); addInventoryItem(player2, item.itemId, item.amount); }
    for (const item of offer2) { removeInventoryItem(player2, item.itemId, item.amount); addInventoryItem(player1, item.itemId, item.amount); }
    const writer1 = new EoWriter();
    writer1.addByte(PacketAction.Use); writer1.addByte(PacketFamily.Trade); writer1.addShort(player2.id);
    player1.send(writer1);
    const writer2 = new EoWriter();
    writer2.addByte(PacketAction.Use); writer2.addByte(PacketFamily.Trade); writer2.addShort(player1.id);
    player2.send(writer2);
    player1.tradeSession = undefined;
    player2.tradeSession = undefined;
    Logger.ok('TRADE', `Trade completed between ${char1.name} and ${char2.name}`);
}

function removeInventoryItem(client, itemId, amount) {
    const char = client.character;
    if (!char) return;
    const inv = char.inventory.find((i) => i.item_id === itemId);
    if (!inv) return;
    inv.amount -= amount;
    if (inv.amount <= 0) char.inventory = char.inventory.filter((i) => i.item_id !== itemId);
    client.server.db.setInventoryItem(char.id, itemId, inv.amount || 0);
}

function addInventoryItem(client, itemId, amount) {
    const char = client.character;
    if (!char) return;
    const inv = char.inventory.find((i) => i.item_id === itemId);
    if (inv) { inv.amount += amount; }
    else { char.inventory.push({ item_id: itemId, amount }); }
    client.server.db.setInventoryItem(char.id, itemId, inv ? inv.amount : amount);
}

function sendTradeUpdate(client, session) {
    if (!session) return;
    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Trade);
    writer.addShort(client.id);
    for (const item of session.myOffer) { writer.addShort(item.itemId); writer.addInt(item.amount); }
    writer.addByte(255);
    for (const item of session.partnerOffer) { writer.addShort(item.itemId); writer.addInt(item.amount); }
    writer.addByte(255);
    client.send(writer);
}

function Trade_Remove(client, reader) {
    if (!client.character) return;

    const packet = TradeRemoveClientPacket.deserialize(reader);
    const itemId = packet.itemId;
    const session = client.tradeSession;
    if (!session) return;
    const idx = session.myOffer.findIndex(o => o.itemId === itemId);
    if (idx === -1) return;
    session.myOffer.splice(idx, 1);
    session.myAgreed = false;
    session.partnerAgreed = false;
    sendTradeUpdate(client, session);
    sendTradeUpdate(session.partner, session.partner.tradeSession);
}

PacketHandler.instance.register(PacketFamily.Trade, PacketAction.Request, Trade_Request, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Trade, PacketAction.Accept, Trade_Accept, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Trade, PacketAction.Remove, Trade_Remove, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Trade, PacketAction.Close, Trade_Close, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Trade, PacketAction.Add, Trade_Add, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Trade, PacketAction.Agree, Trade_Agree, 'playing', 0);
