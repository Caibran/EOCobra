import { PacketFamily, PacketAction, FacePlayerClientPacket, FacePlayerServerPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';

/**
 * Face_Player — Change character facing direction.
 */
function Face_Player(client, reader) {
    if (!client.character) return;
    if (client.character.sitting !== 0) return;

    const packet = FacePlayerClientPacket.deserialize(reader);
    const direction = packet.direction;
    if (direction > 3) return;

    client.character.direction = direction;

    // Broadcast to nearby players
    for (const [, otherClient] of client.server.clients) {
        if (otherClient.id === client.id) continue;
        if (otherClient.state !== ClientState.Playing) continue;
        if (otherClient.character?.mapId !== client.character.mapId) continue;

        const reply = new FacePlayerServerPacket();
        reply.playerId = client.id;
        reply.direction = direction;
        otherClient.sendPacket(reply);
    }
}

// Register handler
PacketHandler.instance.register(PacketFamily.Face, PacketAction.Player, Face_Player, 'playing', 0);
