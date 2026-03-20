import {
    PacketFamily,
    PacketAction,
    EoReader,
    EoWriter,
} from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

/**
 * Sit_Request — Player sits down or stands up.
 */
function Sit_Request(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const action = reader.getChar(); // 1 = sit, 2 = stand

    const char = client.character;

    if (action === 1) {
        // Sit down — check if on a chair tile
        const mapInst = client.server.mapManager.get(char.mapId);
        if (mapInst && mapInst.isChair(char.x, char.y)) {
            char.sitting = 2; // chair sit
        } else {
            char.sitting = 1; // floor sit
        }
    } else {
        char.sitting = 0; // stand
    }

    // Broadcast to players on map
    for (const [, otherClient] of client.server.clients) {
        if (otherClient.state !== ClientState.Playing) continue;
        if (otherClient.character?.mapId !== char.mapId) continue;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Player);
        writer.addByte(PacketFamily.Sit);
        writer.addShort(client.id);
        writer.addChar(char.x);
        writer.addChar(char.y);
        writer.addChar(char.direction);
        writer.addChar(char.sitting);
        otherClient.send(writer);
    }
}

// Register handler
PacketHandler.instance.register(PacketFamily.Sit, PacketAction.Request, Sit_Request, 'playing', 0.5);
