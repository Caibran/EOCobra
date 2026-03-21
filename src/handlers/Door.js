import { PacketFamily, PacketAction, DoorOpenClientPacket, DoorOpenServerPacket, Coords, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';

/**
 * Door_Open — Player opening a door on the map.
 */
function Door_Open(client, reader) {
    if (!client.character) return;

    const packet = DoorOpenClientPacket.deserialize(reader);
    const char = client.character;
    const mapInst = client.server.mapManager.get(char.mapId);
    if (!mapInst) return;

    // Check if there's a door warp at this position
    const warp = mapInst.getWarp(packet.coords.x, packet.coords.y);
    if (!warp || warp.door === 0) return;

    // Broadcast door open to all players on this map
    const reply = new DoorOpenServerPacket();
    const coords = new Coords();
    coords.x = packet.coords.x;
    coords.y = packet.coords.y;
    reply.coords = coords;

    for (const [, otherClient] of client.server.clients) {
        if (otherClient.state !== ClientState.Playing) continue;
        if (otherClient.character?.mapId !== char.mapId) continue;
        otherClient.sendPacket(reply);
    }
}

PacketHandler.instance.register(34, PacketAction.Open, Door_Open, 'playing', 0);
