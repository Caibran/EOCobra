import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

/**
 * Refresh_Request — Client requests map state refresh.
 *
 * etheos: PACKET_REFRESH, PACKET_REQUEST
 * Calls character->Refresh() which re-sends the full map state.
 * Reply: Same as entering a map — nearby characters, NPCs, ground items.
 */
function Refresh_Request(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const char = client.character;
    const map = client.server.mapManager.get(char.mapId);
    if (!map) return;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Refresh);

    // Nearby characters
    const nearbyClients: EOClient[] = [];
    for (const [, other] of client.server.clients) {
        if (other.id === client.id) continue;
        if (other.state !== ClientState.Playing) continue;
        if (other.character?.mapId !== char.mapId) continue;
        nearbyClients.push(other);
    }

    // Characters
    writer.addChar(nearbyClients.length);
    writer.addByte(255); // break

    for (const other of nearbyClients) {
        const oc = other.character!;
        writer.addShort(other.id);
        writer.addShort(oc.id);
        writer.addString(oc.name);
        writer.addByte(255);
        writer.addShort(oc.id); // title display
        writer.addChar(oc.x);
        writer.addChar(oc.y);
        writer.addChar(oc.direction);
        writer.addChar(6);
        writer.addString(oc.guildTag || '   ');
        writer.addChar(oc.level);
        writer.addChar(oc.gender);
        writer.addChar(oc.hairstyle);
        writer.addChar(oc.haircolor);
        writer.addChar(oc.race);
        writer.addShort(oc.maxHp);
        writer.addShort(oc.hp);
        writer.addShort(oc.maxTp);
        writer.addShort(oc.tp);

        // Equipment dollgraphics (boots, armor, 0, 0, armor, 0, hat, shield, weapon)
        const getGfx = (slot: number) => {
            const itemId = oc.paperdoll[slot] || 0;
            if (itemId <= 0) return 0;
            const eif = client.server.gameData.getItem(itemId);
            return eif ? (eif.spec1 === 65535 ? 0 : eif.spec1) : 0;
        };
        writer.addShort(getGfx(0));  // boots
        writer.addShort(0);
        writer.addShort(0);
        writer.addShort(0);
        writer.addShort(getGfx(4));  // armor
        writer.addShort(0);
        writer.addShort(getGfx(6));  // hat
        writer.addShort(getGfx(7));  // shield
        writer.addShort(getGfx(8));  // weapon

        writer.addChar(oc.sitting || 0);
        writer.addChar(0); // hidden
        writer.addByte(255);
    }

    writer.addByte(255); // end chars

    // NPCs
    for (const npc of map.npcs) {
        if (!npc.alive) continue;
        writer.addChar(npc.index);
        writer.addShort(npc.id);
        writer.addChar(npc.x);
        writer.addChar(npc.y);
        writer.addChar(npc.direction);
    }

    writer.addByte(255); // end npcs

    // Ground items
    for (const item of map.groundItems) {
        writer.addShort(item.uid);
        writer.addShort(item.itemId);
        writer.addChar(item.x);
        writer.addChar(item.y);
        writer.addThree(item.amount);
    }

    client.send(writer);
}

PacketHandler.instance.register(PacketFamily.Refresh, PacketAction.Request, Refresh_Request, 'playing', 1.0);
