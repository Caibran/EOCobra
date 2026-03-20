import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

/**
 * Emote_Report — Player performs an emote.
 *
 * etheos: PACKET_EMOTE, PACKET_REPORT
 * Read: GetChar(emote)
 * Broadcast: EMOTE:PLAYER — AddShort(playerID), AddChar(emote)
 */
function Emote_Report(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const emote = reader.getChar();
    const char = client.character;

    // Broadcast to nearby
    const writer = new EoWriter();
    writer.addByte(PacketAction.Player);
    writer.addByte(PacketFamily.Emote);
    writer.addShort(client.id);
    writer.addChar(emote);

    for (const [, other] of client.server.clients) {
        if (other.id === client.id) continue;
        if (other.state !== ClientState.Playing) continue;
        if (other.character?.mapId !== char.mapId) continue;
        other.send(writer);
    }
}

PacketHandler.instance.register(PacketFamily.Emote, PacketAction.Report, Emote_Report, 'playing', 0.5);
