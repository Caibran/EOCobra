import { PacketFamily, PacketAction, EoWriter, PartyRequestClientPacket, PartyAcceptClientPacket, PartyRemoveClientPacket, PartyTakeClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';

const PARTY_REQUEST_JOIN = 0;
const PARTY_REQUEST_INVITE = 1;

export class Party {
    static nextId = 1;
    id;
    leaderId;
    members = [];
    constructor(leaderId, otherId) {
        this.id = Party.nextId++;
        this.leaderId = leaderId;
        this.members = [leaderId, otherId];
    }
}

function getParties(client) {
    if (!client.server._parties) client.server._parties = new Map();
    return client.server._parties;
}
function getClientParty(client) {
    const pd = client.partyData;
    if (!pd) return undefined;
    return getParties(client).get(pd.partyId);
}
function setClientParty(client, party, isLeader) {
    client.partyData = { partyId: party.id, leader: isLeader };
}
function clearClientParty(client) { client.partyData = undefined; }

function sendMemberList(client, party, create) {
    const writer = new EoWriter();
    writer.addByte(create ? PacketAction.Create : PacketAction.List);
    writer.addByte(PacketFamily.Party);
    for (const memberId of party.members) {
        const member = client.server.clients.get(memberId);
        if (!member || !member.character) continue;
        const char = member.character;
        const hpPercent = char.maxHp > 0 ? Math.floor((char.hp / char.maxHp) * 100) : 0;
        writer.addShort(memberId);
        writer.addChar(memberId === party.leaderId ? 1 : 0);
        writer.addChar(char.level);
        writer.addChar(Math.max(0, Math.min(100, hpPercent)));
        writer.addString(char.name);
        writer.addByte(255);
    }
    client.send(writer);
}

function Party_Request(client, reader) {
    if (!client.character) return;

    const packet = PartyRequestClientPacket.deserialize(reader);
    const type = packet.requestType;
    const targetId = packet.playerId;
    if (type !== PARTY_REQUEST_JOIN && type !== PARTY_REQUEST_INVITE) return;

    const target = client.server.clients.get(targetId);
    if (!target || target.state !== ClientState.Playing || !target.character) return;
    if (target.character.mapId !== client.character.mapId) return;

    client.partyTrustSend = targetId;
    target.partyTrustRecv = client.id;
    client.partySendType = type;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Request);
    writer.addByte(PacketFamily.Party);
    writer.addChar(type);
    writer.addShort(client.id);
    writer.addString(client.character.name);
    target.send(writer);
}

function Party_Accept(client, reader) {
    if (!client.character) return;

    const packet = PartyAcceptClientPacket.deserialize(reader);
    const inviterId = packet.playerId;
    const inviter = client.server.clients.get(inviterId);
    if (!inviter || !inviter.character) return;
    if (inviter.partyTrustSend !== client.id) return;
    if (client.partyTrustRecv !== inviterId) return;

    const sendType = inviter.partySendType;
    const parties = getParties(client);

    if (sendType === PARTY_REQUEST_JOIN) {
        const inviterParty = getClientParty(inviter);
        if (inviterParty) leaveParty(inviter, inviterParty, parties);
        let targetParty = getClientParty(client);
        if (!targetParty) {
            targetParty = new Party(client.id, inviter.id);
            parties.set(targetParty.id, targetParty);
            setClientParty(client, targetParty, true);
            setClientParty(inviter, targetParty, false);
            sendMemberList(client, targetParty, true);
            sendMemberList(inviter, targetParty, true);
        } else {
            joinParty(inviter, targetParty);
        }
    } else if (sendType === PARTY_REQUEST_INVITE) {
        const clientParty = getClientParty(client);
        if (clientParty) leaveParty(client, clientParty, parties);
        let inviterParty = getClientParty(inviter);
        if (!inviterParty) {
            inviterParty = new Party(inviter.id, client.id);
            parties.set(inviterParty.id, inviterParty);
            setClientParty(inviter, inviterParty, true);
            setClientParty(client, inviterParty, false);
            sendMemberList(inviter, inviterParty, true);
            sendMemberList(client, inviterParty, true);
        } else {
            joinParty(client, inviterParty);
        }
    }
    client.partyTrustRecv = undefined;
    inviter.partyTrustSend = undefined;
}

function joinParty(client, party) {
    party.members.push(client.id);
    setClientParty(client, party, false);
    const char = client.character;
    const hpPercent = char.maxHp > 0 ? Math.floor((char.hp / char.maxHp) * 100) : 0;
    const addWriter = new EoWriter();
    addWriter.addByte(PacketAction.Add);
    addWriter.addByte(PacketFamily.Party);
    addWriter.addShort(client.id);
    addWriter.addChar(0);
    addWriter.addChar(char.level);
    addWriter.addChar(Math.max(0, Math.min(100, hpPercent)));
    addWriter.addString(char.name);
    for (const memberId of party.members) {
        if (memberId === client.id) continue;
        const member = client.server.clients.get(memberId);
        if (member) member.send(addWriter);
    }
    sendMemberList(client, party, true);
}

function leaveParty(client, party, parties) {
    if (party.members.length > 2 && client.id !== party.leaderId) {
        party.members = party.members.filter(id => id !== client.id);
        clearClientParty(client);
        const removeWriter = new EoWriter();
        removeWriter.addByte(PacketAction.Remove);
        removeWriter.addByte(PacketFamily.Party);
        removeWriter.addShort(client.id);
        for (const memberId of party.members) {
            const member = client.server.clients.get(memberId);
            if (member) member.send(removeWriter);
        }
        const closeWriter = new EoWriter();
        closeWriter.addByte(PacketAction.Close);
        closeWriter.addByte(PacketFamily.Party);
        closeWriter.addShort(255);
        client.send(closeWriter);
    } else {
        const closeWriter = new EoWriter();
        closeWriter.addByte(PacketAction.Close);
        closeWriter.addByte(PacketFamily.Party);
        closeWriter.addByte(255);
        for (const memberId of party.members) {
            const member = client.server.clients.get(memberId);
            if (member) { clearClientParty(member); member.send(closeWriter); }
        }
        parties.delete(party.id);
    }
}

function Party_Remove(client, reader) {
    if (!client.character) return;

    const packet = PartyRemoveClientPacket.deserialize(reader);
    const targetId = packet.playerId;
    const party = getClientParty(client);
    if (!party) return;
    if (targetId !== client.id && client.id !== party.leaderId) return;
    const target = client.server.clients.get(targetId);
    if (!target) return;
    leaveParty(target, party, getParties(client));
}

function Party_Take(client, reader) {
    if (!client.character) return;
    PartyTakeClientPacket.deserialize(reader);
    const party = getClientParty(client);
    if (!party) return;
    sendMemberList(client, party, false);
}

PacketHandler.instance.register(PacketFamily.Party, PacketAction.Request, Party_Request, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Party, PacketAction.Accept, Party_Accept, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Party, PacketAction.Remove, Party_Remove, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Party, PacketAction.Take, Party_Take, 'playing', 0);
