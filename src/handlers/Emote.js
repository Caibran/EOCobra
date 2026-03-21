import { PacketFamily, PacketAction, EmoteReportClientPacket, EmotePlayerServerPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';

/**
 * Emote_Report — Player performs an emote.
 */
function Emote_Report(client, reader) {
    if (!client.character) return;

    const packet = EmoteReportClientPacket.deserialize(reader);
    const char = client.character;

    // Broadcast to nearby
    const reply = new EmotePlayerServerPacket();
    reply.playerId = client.id;
    reply.emote = packet.emote;

    for (const [, other] of client.server.clients) {
        if (other.id === client.id) continue;
        if (other.state !== ClientState.Playing) continue;
        if (other.character?.mapId !== char.mapId) continue;
        other.sendPacket(reply);
    }
}

PacketHandler.instance.register(PacketFamily.Emote, PacketAction.Report, Emote_Report, 'playing', 0.5);
