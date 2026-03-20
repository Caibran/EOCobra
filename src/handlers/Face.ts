import {
    PacketFamily,
    PacketAction,
    EoReader,
    EoWriter,
} from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

/**
 * Face_Player — Change character facing direction.
 *
 * Reference: EOEngine/src/handlers/Face.cpp (derived from protocol study)
 */
function Face_Player(client: EOClient, reader: EoReader): void {
    if (!client.character) return;
    if (client.character.sitting !== 0) return;

    const direction = reader.getChar();
    if (direction > 3) return;

    client.character.direction = direction;

    // Broadcast to nearby players
    for (const [, otherClient] of client.server.clients) {
        if (otherClient.id === client.id) continue;
        if (otherClient.state !== ClientState.Playing) continue;
        if (otherClient.character?.mapId !== client.character.mapId) continue;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Player);
        writer.addByte(PacketFamily.Face);
        writer.addShort(client.id);
        writer.addChar(direction);
        otherClient.send(writer);
    }
}

// Register handler
PacketHandler.instance.register(PacketFamily.Face, PacketAction.Player, Face_Player, 'playing', 0);
