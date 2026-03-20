import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient } from '../net/EOClient.js';

/**
 * Internal_Null — No-op ping/keepalive.
 * Internal_Warp — Death warp (respawn to spawn point).
 *
 * Note: etheos uses PACKET_INTERNAL with custom sub-packet IDs.
 * These are internal server packets, not standard EO client packets.
 * We register them but they may never be received from a normal client.
 */

// etheos uses custom internal packet IDs — we map to closest PacketAction values
// PACKET_INTERNAL_NULL = 0, PACKET_INTERNAL_WARP = 1

function Internal_Null(client: EOClient, reader: EoReader): void {
    // No-op — silently consume
}

function Internal_Warp(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const char = client.character;

    // Death warp — send player to their spawn point
    const spawnPoint = client.server.configLoader.getSpawnPoint(char.level);
    if (spawnPoint) {
        char.mapId = spawnPoint.map;
        char.x = spawnPoint.x;
        char.y = spawnPoint.y;
    }

    // TODO: Trigger actual warp packet sequence
}

// Note: Internal packets use non-standard family/action IDs in etheos.
// We register on PacketFamily.Internal if it exists in eolib, otherwise these are stubs.
try {
    PacketHandler.instance.register((PacketFamily as any).Internal || 255, PacketAction.Ping, Internal_Null, 'any', 0);
} catch {
    // PacketFamily.Internal may not exist — these are custom packets
}
