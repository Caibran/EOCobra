import {
    PacketFamily,
    PacketAction,
    EoReader,
    EoWriter,
} from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

// Party request types (from etheos)
const PARTY_REQUEST_JOIN = 0;
const PARTY_REQUEST_INVITE = 1;

/**
 * Structure stored on each client when they're in a party.
 */
export interface PartyData {
    partyId: number;
    leader: boolean;
}

/**
 * Active party instance managed by the server.
 */
export class Party {
    static nextId = 1;

    id: number;
    leaderId: number;
    members: number[] = []; // client IDs

    constructor(leaderId: number, otherId: number) {
        this.id = Party.nextId++;
        this.leaderId = leaderId;
        this.members = [leaderId, otherId];
    }
}

/**
 * Global registry of active parties, tracked on EOServer.
 * We store a simple Map keyed by partyId.
 */
function getParties(client: EOClient): Map<number, Party> {
    if (!(client.server as any)._parties) {
        (client.server as any)._parties = new Map<number, Party>();
    }
    return (client.server as any)._parties;
}

function getClientParty(client: EOClient): Party | undefined {
    const pd = (client as any).partyData as PartyData | undefined;
    if (!pd) return undefined;
    return getParties(client).get(pd.partyId);
}

function setClientParty(client: EOClient, party: Party, isLeader: boolean): void {
    (client as any).partyData = { partyId: party.id, leader: isLeader } as PartyData;
}

function clearClientParty(client: EOClient): void {
    (client as any).partyData = undefined;
}

/**
 * Send party member list to a character.
 * etheos: PACKET_PARTY, create ? PACKET_CREATE : PACKET_LIST
 */
function sendMemberList(client: EOClient, party: Party, create: boolean): void {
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
        writer.addByte(255); // break string
    }

    client.send(writer);
}

/**
 * Party_Request — Invite/Join request.
 * etheos: reader.GetChar() = type (JOIN=0, INVITE=1), reader.GetShort() = invitee pid
 */
function Party_Request(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const type = reader.getChar(); // 0 = join, 1 = invite
    const targetId = reader.getShort();

    if (type !== PARTY_REQUEST_JOIN && type !== PARTY_REQUEST_INVITE) return;

    const target = client.server.clients.get(targetId);
    if (!target || target.state !== ClientState.Playing || !target.character) return;
    if (target.character.mapId !== client.character.mapId) return;

    // Store trust for accept validation
    (client as any).partyTrustSend = targetId;
    (target as any).partyTrustRecv = client.id;
    (client as any).partySendType = type;

    // Send request to target
    const writer = new EoWriter();
    writer.addByte(PacketAction.Request);
    writer.addByte(PacketFamily.Party);
    writer.addChar(type);
    writer.addShort(client.id);
    writer.addString(client.character.name);
    target.send(writer);
}

/**
 * Party_Accept — Accept an invite/join request.
 * etheos: reader.GetChar() = type, reader.GetShort() = inviter pid
 */
function Party_Accept(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const _type = reader.getChar();
    const inviterId = reader.getShort();

    const inviter = client.server.clients.get(inviterId);
    if (!inviter || !inviter.character) return;

    // Validate trust chain
    if ((inviter as any).partyTrustSend !== client.id) return;
    if ((client as any).partyTrustRecv !== inviterId) return;

    const sendType = (inviter as any).partySendType;
    const parties = getParties(client);

    if (sendType === PARTY_REQUEST_JOIN) {
        // Inviter wants to join target's party
        const inviterParty = getClientParty(inviter);
        if (inviterParty) {
            leaveParty(inviter, inviterParty, parties);
        }

        let targetParty = getClientParty(client);
        if (!targetParty) {
            // Create new party with target as leader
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
        // Inviter invited target to their party
        const clientParty = getClientParty(client);
        if (clientParty) {
            leaveParty(client, clientParty, parties);
        }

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

    // Clear trust
    (client as any).partyTrustRecv = undefined;
    (inviter as any).partyTrustSend = undefined;
}

/**
 * Join an existing party and notify all members.
 * etheos: PACKET_PARTY, PACKET_ADD
 */
function joinParty(client: EOClient, party: Party): void {
    party.members.push(client.id);
    setClientParty(client, party, false);

    const char = client.character!;
    const hpPercent = char.maxHp > 0 ? Math.floor((char.hp / char.maxHp) * 100) : 0;

    // Notify existing members
    const addWriter = new EoWriter();
    addWriter.addByte(PacketAction.Add);
    addWriter.addByte(PacketFamily.Party);
    addWriter.addShort(client.id);
    addWriter.addChar(0); // not leader
    addWriter.addChar(char.level);
    addWriter.addChar(Math.max(0, Math.min(100, hpPercent)));
    addWriter.addString(char.name);

    for (const memberId of party.members) {
        if (memberId === client.id) continue;
        const member = client.server.clients.get(memberId);
        if (member) member.send(addWriter);
    }

    // Send full list to the new member
    sendMemberList(client, party, true);
}

/**
 * Leave a party, or delete it if <= 2 members remain.
 * etheos: PACKET_PARTY/REMOVE + PACKET_PARTY/CLOSE
 */
function leaveParty(client: EOClient, party: Party, parties: Map<number, Party>): void {
    if (party.members.length > 2 && client.id !== party.leaderId) {
        // Regular leave
        party.members = party.members.filter(id => id !== client.id);
        clearClientParty(client);

        // Notify remaining members
        const removeWriter = new EoWriter();
        removeWriter.addByte(PacketAction.Remove);
        removeWriter.addByte(PacketFamily.Party);
        removeWriter.addShort(client.id);

        for (const memberId of party.members) {
            const member = client.server.clients.get(memberId);
            if (member) member.send(removeWriter);
        }

        // Close party window for the leaver
        const closeWriter = new EoWriter();
        closeWriter.addByte(PacketAction.Close);
        closeWriter.addByte(PacketFamily.Party);
        closeWriter.addShort(255);
        client.send(closeWriter);
    } else {
        // Disband: close for everyone
        const closeWriter = new EoWriter();
        closeWriter.addByte(PacketAction.Close);
        closeWriter.addByte(PacketFamily.Party);
        closeWriter.addByte(255);

        for (const memberId of party.members) {
            const member = client.server.clients.get(memberId);
            if (member) {
                clearClientParty(member);
                member.send(closeWriter);
            }
        }

        parties.delete(party.id);
    }
}

/**
 * Party_Remove — Remove a player from a party (leave or kick).
 * etheos: reader.GetShort() = target pid
 */
function Party_Remove(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const targetId = reader.getShort();
    const party = getClientParty(client);
    if (!party) return;

    // Only leader can kick. Anyone can leave themselves.
    if (targetId !== client.id && client.id !== party.leaderId) return;

    const target = client.server.clients.get(targetId);
    if (!target) return;

    leaveParty(target, party, getParties(client));
}

/**
 * Party_Take — Request refreshed member list.
 * etheos: sends PACKET_PARTY/LIST
 */
function Party_Take(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const party = getClientParty(client);
    if (!party) return;

    sendMemberList(client, party, false);
}

// Register handlers (matching etheos)
PacketHandler.instance.register(PacketFamily.Party, PacketAction.Request, Party_Request, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Party, PacketAction.Accept, Party_Accept, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Party, PacketAction.Remove, Party_Remove, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Party, PacketAction.Take, Party_Take, 'playing', 0);
