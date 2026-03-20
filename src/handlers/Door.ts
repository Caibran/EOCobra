import {
    PacketFamily,
    PacketAction,
    EoReader,
    EoWriter,
} from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';
import { Logger } from '../utils/Logger.js';

/**
 * Door_Open — Player opening a door on the map.
 *
 * Reference: etheos/src/handlers/Door.cpp
 * etheos: reads x,y, calls map->OpenDoor(character, x, y)
 * OpenDoor checks for a door warp, broadcasts Door:Open to nearby players,
 * sets warp.open = true, and schedules a close timer.
 */
function Door_Open(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const x = reader.getChar();
    const y = reader.getChar();

    const char = client.character;
    const mapInst = client.server.mapManager.get(char.mapId);
    if (!mapInst) return;

    // Check if there's a door warp at this position
    const warp = mapInst.getWarp(x, y);
    if (!warp || warp.door === 0) return; // No door here

    // TODO: Key requirement check (warp.door > 1 means key needed)

    // Broadcast door open to all players on this map in range
    for (const [, otherClient] of client.server.clients) {
        if (otherClient.state !== ClientState.Playing) continue;
        if (otherClient.character?.mapId !== char.mapId) continue;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Open);
        writer.addByte(PacketFamily.Door);
        writer.addChar(x);
        writer.addShort(y);
        otherClient.send(writer);
    }

    // Mark the warp as open (allow walking through)
    // Note: In etheos this is tracked per-map with a timer to auto-close.
    // For now we just allow it — the client handles the visual.
}

// PACKET_DOOR = 34
PacketHandler.instance.register(34, PacketAction.Open, Door_Open, 'playing', 0);
