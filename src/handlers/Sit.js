import { PacketFamily, PacketAction, SitRequestClientPacket, SitPlayerServerPacket, SitAction, Coords, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';

/**
 * Sit_Request — Player sits down or stands up.
 */
function Sit_Request(client, reader) {
    if (!client.character) return;

    const packet = SitRequestClientPacket.deserialize(reader);
    const char = client.character;

    if (packet.sitAction === SitAction.Sit) {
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
    const reply = new SitPlayerServerPacket();
    reply.playerId = client.id;
    const coords = new Coords();
    coords.x = char.x;
    coords.y = char.y;
    reply.coords = coords;
    reply.direction = char.direction;

    for (const [, otherClient] of client.server.clients) {
        if (otherClient.state !== ClientState.Playing) continue;
        if (otherClient.character?.mapId !== char.mapId) continue;
        otherClient.sendPacket(reply);
    }
}

PacketHandler.instance.register(PacketFamily.Sit, PacketAction.Request, Sit_Request, 'playing', 0.5);
