import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';
import { Logger } from '../utils/Logger.js';

/**
 * AdminInteract_Tell — "Talk to admin" message (#request).
 *
 * etheos: PACKET_ADMININTERACT, PACKET_TELL
 * Read: GetEndString(message)
 * Sends message to all admins of sufficient level.
 */
function AdminInteract_Tell(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const message = reader.getString();
    const char = client.character;

    Logger.log('ADMIN', `[Request from ${char.name}]: ${message}`);

    // Forward to all online admins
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

/**
 * AdminInteract_Report — User report (#report).
 *
 * etheos: PACKET_ADMININTERACT, PACKET_REPORT
 * Read: GetBreakString(reporteeName), GetEndString(message)
 * Sends report to admins.
 */
function AdminInteract_Report(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const reportee = reader.getString(); // break string — first part
    // Skip to message after break
    const message = reader.getString();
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
