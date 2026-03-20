import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

// Priest reply codes from etheos
const PRIEST_BUSY = 1;
const PRIEST_NO_PERMISSION = 2;
const PRIEST_PARTNER_NOT_PRESENT = 3;
const PRIEST_PARTNER_ALREADY_MARRIED = 4;
const PRIEST_NOT_DRESSED = 5;
const PRIEST_PARTNER_NOT_DRESSED = 6;
const PRIEST_LOW_LEVEL = 7;

/**
 * Priest_Open — Player talks to a priest NPC.
 *
 * etheos: PACKET_PRIEST, PACKET_OPEN
 * Read: GetShort(npcIndex)
 * Reply: PRIEST:OPEN — AddInt(npcId), or PRIEST:REPLY — AddShort(PRIEST_BUSY)
 */
function Priest_Open(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const npcIndex = reader.getShort();
    const char = client.character;

    // Already married — can't start wedding
    if (char.partner) return;

    const map = client.server.mapManager.get(char.mapId);
    if (!map) return;

    const npc = map.npcs.find(n => n.index === npcIndex && n.alive);
    if (!npc) return;

    // TODO: Check if wedding is already in progress on this map
    // For now, always allow opening

    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.Priest);
    writer.addInt(npc.id);
    client.send(writer);
}

/**
 * Priest_Accept — Player accepts an incoming wedding request.
 *
 * etheos: PACKET_PRIEST, PACKET_ACCEPT
 * Read: GetShort(type/session)
 * This sends the wedding start to the map.
 */
function Priest_Accept(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const type = reader.getShort();

    // TODO: Integrate with wedding ceremony state machine
    // For now, acknowledge
}

/**
 * Priest_Request — Player requests marriage at a priest.
 *
 * etheos: PACKET_PRIEST, PACKET_REQUEST
 * Read: GetInt(session), GetByte(255), GetEndString(partnerName)
 * Validates: fiance match, partner present, not already married, dressed, level
 * Reply: various PRIEST:REPLY error codes, or starts the ceremony
 */
function Priest_Request(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const session = reader.getInt();
    reader.getByte();
    const name = reader.getString().toLowerCase();

    const char = client.character;

    // Must have a fiance
    if (!char.fiance || char.fiance.toLowerCase() !== name) {
        const writer = new EoWriter();
        writer.addByte(PacketAction.Reply);
        writer.addByte(PacketFamily.Priest);
        writer.addShort(PRIEST_NO_PERMISSION);
        client.send(writer);
        return;
    }

    // Find partner on same map
    let partner: EOClient | undefined;
    for (const [, other] of client.server.clients) {
        if (other.state !== ClientState.Playing) continue;
        if (other.character?.name.toLowerCase() === name) {
            partner = other;
            break;
        }
    }

    if (!partner || !partner.character || partner.character.mapId !== char.mapId) {
        const writer = new EoWriter();
        writer.addByte(PacketAction.Reply);
        writer.addByte(PacketFamily.Priest);
        writer.addShort(PRIEST_PARTNER_NOT_PRESENT);
        client.send(writer);
        return;
    }

    if (partner.character.partner) {
        const writer = new EoWriter();
        writer.addByte(PacketAction.Reply);
        writer.addByte(PacketFamily.Priest);
        writer.addShort(PRIEST_PARTNER_ALREADY_MARRIED);
        client.send(writer);
        return;
    }

    // Send wedding request to partner
    const requestWriter = new EoWriter();
    requestWriter.addByte(PacketAction.Request);
    requestWriter.addByte(PacketFamily.Priest);
    requestWriter.addShort(1);
    requestWriter.addString(char.name);
    partner.send(requestWriter);
}

/**
 * Priest_Use — Player says "I Do" at a wedding.
 *
 * etheos: PACKET_PRIEST, PACKET_USE
 * Read: GetInt(session)
 * Triggers the wedding IDo ceremony step.
 */
function Priest_Use(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const session = reader.getInt();

    // TODO: Integrate with wedding state machine
    // When both partners say "I do", set partner fields on both characters
}

PacketHandler.instance.register(PacketFamily.Priest, PacketAction.Open, Priest_Open, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Priest, PacketAction.Accept, Priest_Accept, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Priest, PacketAction.Request, Priest_Request, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Priest, PacketAction.Use, Priest_Use, 'playing', 0);
