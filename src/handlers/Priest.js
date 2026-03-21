import { PacketFamily, PacketAction, EoWriter, PriestOpenClientPacket, PriestAcceptClientPacket, PriestRequestClientPacket, PriestUseClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';

const PRIEST_NO_PERMISSION = 2;
const PRIEST_PARTNER_NOT_PRESENT = 3;
const PRIEST_PARTNER_ALREADY_MARRIED = 4;

function Priest_Open(client, reader) {
    if (!client.character) return;

    const packet = PriestOpenClientPacket.deserialize(reader);
    const npcIndex = packet.npcIndex;
    const char = client.character;
    if (char.partner) return;

    const map = client.server.mapManager.get(char.mapId);
    if (!map) return;
    const npc = map.npcs.find(n => n.index === npcIndex && n.alive);
    if (!npc) return;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.Priest);
    writer.addInt(npc.id);
    client.send(writer);
}

function Priest_Accept(client, reader) {
    if (!client.character) return;
    PriestAcceptClientPacket.deserialize(reader);
    // TODO: Integrate with wedding ceremony state machine
}

function Priest_Request(client, reader) {
    if (!client.character) return;

    const packet = PriestRequestClientPacket.deserialize(reader);
    const name = packet.name.toLowerCase();
    const char = client.character;

    if (!char.fiance || char.fiance.toLowerCase() !== name) {
        const writer = new EoWriter();
        writer.addByte(PacketAction.Reply);
        writer.addByte(PacketFamily.Priest);
        writer.addShort(PRIEST_NO_PERMISSION);
        client.send(writer);
        return;
    }

    let partner;
    for (const [, other] of client.server.clients) {
        if (other.state !== ClientState.Playing) continue;
        if (other.character?.name.toLowerCase() === name) { partner = other; break; }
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

    const requestWriter = new EoWriter();
    requestWriter.addByte(PacketAction.Request);
    requestWriter.addByte(PacketFamily.Priest);
    requestWriter.addShort(1);
    requestWriter.addString(char.name);
    partner.send(requestWriter);
}

function Priest_Use(client, reader) {
    if (!client.character) return;
    PriestUseClientPacket.deserialize(reader);
    // TODO: Integrate with wedding state machine
}

PacketHandler.instance.register(PacketFamily.Priest, PacketAction.Open, Priest_Open, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Priest, PacketAction.Accept, Priest_Accept, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Priest, PacketAction.Request, Priest_Request, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Priest, PacketAction.Use, Priest_Use, 'playing', 0);
