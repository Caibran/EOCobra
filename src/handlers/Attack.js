import { PacketFamily, PacketAction, EoWriter, AttackUseClientPacket, AttackPlayerServerPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';
import { randInt } from '../utils/hash.js';

/**
 * Attack_Use — Player performs a melee attack.
 */
function Attack_Use(client, reader) {
    if (!client.character) return;

    const packet = AttackUseClientPacket.deserialize(reader);
    const direction = packet.direction;
    const timestamp = packet.timestamp;
    const char = client.character;

    if (char.sitting !== 0) return;
    if (direction > 3) return;

    // Enforce timestamps
    if (client.server.config.timestamps.enforceTimestamps) {
        if (char.lastTimestamp && timestamp - char.lastTimestamp < 48) return;
    }
    char.lastTimestamp = timestamp;

    // Weight enforcement
    if (Number(client.server.config.timestamps.enforceWeight) >= 1) {
        if (char.weight > char.maxWeight) return;
    }

    char.direction = direction;

    // Calculate target tile
    let tx = char.x, ty = char.y;
    switch (direction) {
        case 0: ty++; break;
        case 1: tx--; break;
        case 2: ty--; break;
        case 3: tx++; break;
    }

    // Broadcast attack animation to nearby players
    const attackReply = new AttackPlayerServerPacket();
    attackReply.playerId = client.id;
    attackReply.direction = direction;

    for (const [, otherClient] of client.server.clients) {
        if (otherClient.id === client.id) continue;
        if (otherClient.state !== ClientState.Playing) continue;
        if (otherClient.character?.mapId !== char.mapId) continue;
        otherClient.sendPacket(attackReply);
    }

    // Check if an NPC is at the target tile
    const mapInst = client.server.mapManager.get(char.mapId);
    if (!mapInst) return;

    for (const npc of mapInst.npcs) {
        if (!npc.alive) continue;
        if (npc.x !== tx || npc.y !== ty) continue;

        const enfData = client.server.gameData.getNpc(npc.id);
        if (!enfData) break;

        const baseDam = randInt(char.mindam, char.maxdam);
        const defense = enfData.armor || 0;
        const damage = Math.max(1, baseDam - Math.floor(defense / 2));
        const limitDamage = Math.min(damage, npc.hp);

        npc.hp -= limitDamage;

        if (npc.hp <= 0) {
            client.server.npcAI.killNpc(mapInst, npc, client, limitDamage);
        } else {
            // NPC took damage — Npc_Reply
            const hpPercent = Math.max(0, Math.min(100, Math.round((npc.hp / npc.maxHp) * 100)));
            const writer = new EoWriter();
            writer.addByte(PacketAction.Reply);
            writer.addByte(PacketFamily.Npc);
            writer.addShort(client.id);
            writer.addChar(direction);
            writer.addShort(npc.index);
            writer.addThree(damage);
            writer.addShort(hpPercent);
            writer.addChar(1);

            for (const [, otherClient] of client.server.clients) {
                if (otherClient.state !== ClientState.Playing) continue;
                if (otherClient.character?.mapId !== char.mapId) continue;
                otherClient.send(writer);
            }
        }
        break;
    }
}

PacketHandler.instance.register(PacketFamily.Attack, PacketAction.Use, Attack_Use, 'playing', 0.5);
