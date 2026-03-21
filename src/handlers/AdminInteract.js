import { PacketFamily, PacketAction, EoWriter, AdminInteractTellClientPacket, AdminInteractReportClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';
import { Logger } from '../utils/Logger.js';

function AdminInteract_Tell(client, reader) {
    if (!client.character) return;

    const packet = AdminInteractTellClientPacket.deserialize(reader);
    const message = packet.message;
    const char = client.character;
    Logger.log('ADMIN', `[Request from ${char.name}]: ${message}`);

    const adminMsg = `[Request] ${char.name}: ${message}`;
    for (const [, other] of client.server.clients) {
        if (other.state !== ClientState.Playing) continue;
        if (!other.character || other.character.admin < 1) continue;
        const writer = new EoWriter();
        writer.addByte(PacketAction.Report);
        writer.addByte(PacketFamily.Talk);
        writer.addString(adminMsg);
        other.send(writer);
    }
}

function AdminInteract_Report(client, reader) {
    if (!client.character) return;

    const packet = AdminInteractReportClientPacket.deserialize(reader);
    const reportee = packet.reportee;
    const message = packet.message;
    const char = client.character;
    Logger.log('ADMIN', `[Report from ${char.name} about ${reportee}]: ${message}`);

    const adminMsg = `[Report] ${char.name} reported ${reportee}: ${message}`;
    for (const [, other] of client.server.clients) {
        if (other.state !== ClientState.Playing) continue;
        if (!other.character || other.character.admin < 1) continue;
        const writer = new EoWriter();
        writer.addByte(PacketAction.Report);
        writer.addByte(PacketFamily.Talk);
        writer.addString(adminMsg);
        other.send(writer);
    }
}

PacketHandler.instance.register(PacketFamily.AdminInteract, PacketAction.Tell, AdminInteract_Tell, 'playing', 0);
PacketHandler.instance.register(PacketFamily.AdminInteract, PacketAction.Report, AdminInteract_Report, 'playing', 0);
