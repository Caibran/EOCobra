import {
    PacketFamily,
    PacketAction,
    EoReader,
    EoWriter,
} from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';
import { randInt } from '../utils/hash.js';

/**
 * Attack_Use — Player performs a melee attack.
 * Handles both attacking into empty space (animation only) and hitting NPCs.
 *
 * Reference: etheos Map::Attack + NPC::Damage
 */
function Attack_Use(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const direction = reader.getChar();
    const timestamp = reader.getThree();

    const char = client.character;

    // Can't attack while sitting
    if (char.sitting !== 0) return;
    if (direction > 3) return;

    // Enforce timestamps (etheos: ts_diff < 48)
    if (client.server.config.timestamps.enforceTimestamps) {
        if (char.lastTimestamp && timestamp - char.lastTimestamp < 48) return;
    }
    char.lastTimestamp = timestamp;

    // Weight enforcement
    if (Number(client.server.config.timestamps.enforceWeight) >= 1) {
        if (char.weight > char.maxWeight) return;
    }

    char.direction = direction;

    // Calculate target tile — etheos: DOWN=0(+Y), LEFT=1(-X), UP=2(-Y), RIGHT=3(+X)
    let tx = char.x, ty = char.y;
    switch (direction) {
        case 0: ty++; break;  // Down
        case 1: tx--; break;  // Left
        case 2: ty--; break;  // Up
        case 3: tx++; break;  // Right
    }

    // Broadcast attack animation to nearby players (always, even if no NPC hit)
    // etheos: PACKET_ATTACK, PACKET_PLAYER — sent BEFORE NPC damage
    for (const [, otherClient] of client.server.clients) {
        if (otherClient.id === client.id) continue;
        if (otherClient.state !== ClientState.Playing) continue;
        if (otherClient.character?.mapId !== char.mapId) continue;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Player);
        writer.addByte(PacketFamily.Attack);
        writer.addShort(client.id);
        writer.addChar(direction);
        otherClient.send(writer);
    }

    // Check if an NPC is at the target tile
    const mapInst = client.server.mapManager.get(char.mapId);
    if (!mapInst) return;

    for (const npc of mapInst.npcs) {
        if (!npc.alive) continue;
        if (npc.x !== tx || npc.y !== ty) continue;

        const enfData = client.server.gameData.getNpc(npc.id);
        if (!enfData) break;

        // Only Passive (type 6) and Aggressive (type 0) NPCs can be attacked
        // (etheos: ENF::Passive, ENF::Aggressive)
        // For now, allow attacking any NPC with HP

        // Calculate damage — simplified formula (no RPN engine yet)
        const baseDam = randInt(char.mindam, char.maxdam);
        const defense = enfData.armor || 0;
        const damage = Math.max(1, baseDam - Math.floor(defense / 2));

        // Clamp damage to remaining HP (LimitDamage)
        const limitDamage = Math.min(damage, npc.hp);

        // Apply damage
        npc.hp -= limitDamage;

        if (npc.hp <= 0) {
            // NPC killed — pass damage for the death packet
            client.server.npcAI.killNpc(mapInst, npc, client, limitDamage);
        } else {
            // NPC took damage but survived
            // etheos: PACKET_NPC, PACKET_REPLY
            // AddShort(playerID), AddChar(direction), AddShort(npc.index),
            // AddThree(damage), AddShort(hp_percentage), AddChar(1)
            const hpPercent = Math.max(0, Math.min(100,
                Math.round((npc.hp / npc.maxHp) * 100)));

            for (const [, otherClient] of client.server.clients) {
                if (otherClient.state !== ClientState.Playing) continue;
                if (otherClient.character?.mapId !== char.mapId) continue;

                const writer = new EoWriter();
                writer.addByte(PacketAction.Reply);
                writer.addByte(PacketFamily.Npc);
                writer.addShort(client.id);       // attacker player ID
                writer.addChar(direction);         // attacker direction
                writer.addShort(npc.index);        // NPC index (SHORT, not CHAR)
                writer.addThree(damage);           // damage dealt
                writer.addShort(hpPercent);        // HP as percentage 0-100
                writer.addChar(1);                 // unknown constant (etheos)
                otherClient.send(writer);
            }
        }

        break; // only hit one NPC per attack
    }
}

// Register handler
PacketHandler.instance.register(PacketFamily.Attack, PacketAction.Use, Attack_Use, 'playing', 0.5);
