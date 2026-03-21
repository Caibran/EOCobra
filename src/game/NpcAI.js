import { Logger } from '../utils/Logger.js';
import { EoWriter, PacketFamily, PacketAction } from 'eolib';
import { ClientState } from '../net/EOClient.js';
import { randInt } from '../utils/hash.js';
/**
 * NPC AI controller — handles NPC movement, aggression, combat, and drops.
 * Called each server tick for each loaded map.
 */
export class NpcAI {
    server;
    // Tick counters for NPC actions
    moveTick = 0;
    actionTick = 0;
    speechTick = 0;
    constructor(server) {
        this.server = server;
    }
    /**
     * Process one tick of NPC AI for all loaded maps.
     * Called from the main server tick loop.
     */
    tick() {
        this.moveTick++;
        this.actionTick++;
        this.speechTick++;
        for (const map of this.server.mapManager.getLoadedMaps()) {
            this.tickMap(map);
        }
    }
    /**
     * Process NPCs on a single map.
     */
    tickMap(map) {
        for (const npc of map.npcs) {
            if (!npc.alive) {
                // Handle respawn countdown
                if (npc.respawnCounter > 0) {
                    npc.respawnCounter--;
                    if (npc.respawnCounter <= 0) {
                        this.respawnNpc(map, npc);
                    }
                }
                continue;
            }
            // Movement (every ~20 ticks ≈ 1s — etheos act_speed ~0.75-1.25s)
            if (this.moveTick % 20 === 0) {
                this.moveNpc(map, npc);
            }
            // Aggro check (every ~10 ticks ≈ 500ms)
            if (this.actionTick % 10 === 0) {
                this.checkAggro(map, npc);
            }
            // Speech (every 120 ticks ≈ 60s at 50ms tick rate)
            if (this.speechTick % 1200 === 0) {
                this.trySpeech(map, npc);
            }
        }
    }
    // ─── Movement ──────────────────────────────────────────────────────────────
    moveNpc(map, npc) {
        // Random chance to move (30%)
        if (Math.random() > 0.3)
            return;
        // Type 7 = fixed position
        if (npc.spawnType === 7)
            return;
        const direction = randInt(0, 3);
        let newX = npc.x, newY = npc.y;
        // etheos: DOWN=0, LEFT=1, UP=2, RIGHT=3
        switch (direction) {
            case 0:
                newY++;
                break; // Down
            case 1:
                newX--;
                break; // Left
            case 2:
                newY--;
                break; // Up
            case 3:
                newX++;
                break; // Right
        }
        // Boundary check (don't wander too far from spawn)
        const maxWander = 5;
        if (Math.abs(newX - npc.spawnX) > maxWander || Math.abs(newY - npc.spawnY) > maxWander) {
            return;
        }
        // Tile walkability check (NPCs can't walk through walls either)
        if (!map.isWalkable(newX, newY))
            return;
        // Check for player collision
        if (map.isOccupiedByPlayer(newX, newY, -1, this.server.clients))
            return;
        // Check for other NPC collision
        for (const other of map.npcs) {
            if (other.index === npc.index)
                continue;
            if (other.alive && other.x === newX && other.y === newY)
                return;
        }
        // Move NPC
        npc.x = newX;
        npc.y = newY;
        npc.direction = direction;
        // Broadcast NPC movement to players on this map
        for (const [, client] of this.server.clients) {
            if (client.state !== ClientState.Playing)
                continue;
            if (client.character?.mapId !== map.id)
                continue;
            // etheos: PACKET_NPC(26), PACKET_PLAYER(8)
            const writer = new EoWriter();
            writer.addByte(PacketAction.Player);
            writer.addByte(PacketFamily.Npc);
            writer.addChar(npc.index);
            writer.addChar(npc.x);
            writer.addChar(npc.y);
            writer.addChar(direction);
            writer.addByte(255);
            writer.addByte(255);
            writer.addByte(255);
            client.send(writer);
        }
    }
    // ─── Aggro & Combat ────────────────────────────────────────────────────────
    checkAggro(map, npc) {
        const enfData = this.server.gameData.getNpc(npc.id);
        if (!enfData)
            return;
        // Only hostile NPCs aggro (type 1 = passive, 6/7 = shop/guard)
        // Type 0 = aggressive
        if (npc.spawnType !== 0)
            return;
        // Find nearest player within aggro range (5 tiles)
        let closestClient = null;
        let closestDist = Infinity;
        for (const [, client] of this.server.clients) {
            if (client.state !== ClientState.Playing)
                continue;
            if (client.character?.mapId !== map.id)
                continue;
            if (client.character.hidden)
                continue;
            const dx = Math.abs(client.character.x - npc.x);
            const dy = Math.abs(client.character.y - npc.y);
            const dist = dx + dy; // Manhattan distance
            if (dist <= 5 && dist < closestDist) {
                closestDist = dist;
                closestClient = client;
            }
        }
        if (!closestClient)
            return;
        const char = closestClient.character;
        // If adjacent, attack
        if (closestDist <= 1) {
            this.npcAttack(map, npc, closestClient);
        }
        else {
            // Move toward player
            const dx = char.x - npc.x;
            const dy = char.y - npc.y;
            // etheos: DOWN=0, LEFT=1, UP=2, RIGHT=3
            let dir;
            if (Math.abs(dx) > Math.abs(dy)) {
                dir = dx > 0 ? 3 : 1; // right or left
            }
            else {
                dir = dy > 0 ? 0 : 2; // down or up
            }
            let newX = npc.x, newY = npc.y;
            switch (dir) {
                case 0:
                    newY++;
                    break; // Down
                case 1:
                    newX--;
                    break; // Left
                case 2:
                    newY--;
                    break; // Up
                case 3:
                    newX++;
                    break; // Right
            }
            if (map.isWalkable(newX, newY) && !map.isOccupiedByNpc(newX, newY)) {
                npc.x = newX;
                npc.y = newY;
                npc.direction = dir;
                // Broadcast movement
                for (const [, client] of this.server.clients) {
                    if (client.state !== ClientState.Playing)
                        continue;
                    if (client.character?.mapId !== map.id)
                        continue;
                    const writer = new EoWriter();
                    writer.addByte(PacketAction.Player);
                    writer.addByte(PacketFamily.Npc);
                    writer.addChar(npc.index);
                    writer.addChar(npc.x);
                    writer.addChar(npc.y);
                    writer.addChar(dir);
                    writer.addByte(255);
                    writer.addByte(255);
                    writer.addByte(255);
                    client.send(writer);
                }
            }
        }
    }
    /**
     * NPC attacks an adjacent player.
     * etheos: NPC::Attack — PACKET_NPC, PACKET_PLAYER
     */
    npcAttack(map, npc, client) {
        const char = client.character;
        if (!char)
            return;
        const enfData = this.server.gameData.getNpc(npc.id);
        if (!enfData)
            return;
        // Calculate damage — simplified (no RPN engine)
        const baseDam = randInt(enfData.minDamage, enfData.maxDamage);
        const defense = char.armor || 0;
        const damage = Math.max(0, baseDam - Math.floor(defense / 2));
        // LimitDamage: clamp to remaining HP
        const limitDamage = Math.min(damage, char.hp);
        char.hp -= limitDamage;
        // Determine facing direction toward player
        // etheos: DOWN=0, LEFT=1, UP=2, RIGHT=3
        const dx = char.x - npc.x;
        const dy = char.y - npc.y;
        if (Math.abs(dx) > Math.abs(dy)) {
            npc.direction = dx > 0 ? 3 : 1; // right or left
        }
        else {
            npc.direction = dy > 0 ? 0 : 2; // down or up
        }
        // HP as percentage (0-100) for observers
        const hpPercent = char.maxHp > 0
            ? Math.max(0, Math.min(100, Math.round((char.hp / char.maxHp) * 100)))
            : 0;
        // etheos NPC::Attack packet format: PACKET_NPC, PACKET_PLAYER
        // AddByte(255), AddChar(index), AddChar(1+(hp==0)), AddChar(direction),
        // AddShort(targetPID), AddThree(damage), AddThree(hp%), AddByte(255), AddByte(255)
        // To TARGET only: AddShort(target.hp), AddShort(target.tp)
        // Build base packet for observers
        const obsWriter = new EoWriter();
        obsWriter.addByte(PacketAction.Player);
        obsWriter.addByte(PacketFamily.Npc);
        obsWriter.addByte(255); // break byte
        obsWriter.addChar(npc.index);
        obsWriter.addChar(1 + (char.hp === 0 ? 1 : 0)); // 1=alive, 2=dead
        obsWriter.addChar(npc.direction);
        obsWriter.addShort(client.id); // target player ID
        obsWriter.addThree(damage);
        obsWriter.addThree(hpPercent);
        obsWriter.addByte(255);
        obsWriter.addByte(255);
        // Send to all OTHER players on map
        for (const [, otherClient] of this.server.clients) {
            if (otherClient.id === client.id)
                continue;
            if (otherClient.state !== ClientState.Playing)
                continue;
            if (otherClient.character?.mapId !== map.id)
                continue;
            otherClient.send(obsWriter);
        }
        // Build target packet (same base + HP/TP appended)
        const tgtWriter = new EoWriter();
        tgtWriter.addByte(PacketAction.Player);
        tgtWriter.addByte(PacketFamily.Npc);
        tgtWriter.addByte(255);
        tgtWriter.addChar(npc.index);
        tgtWriter.addChar(1 + (char.hp === 0 ? 1 : 0));
        tgtWriter.addChar(npc.direction);
        tgtWriter.addShort(client.id);
        tgtWriter.addThree(damage);
        tgtWriter.addThree(hpPercent);
        tgtWriter.addByte(255);
        tgtWriter.addByte(255);
        tgtWriter.addShort(char.hp); // absolute HP for target
        tgtWriter.addShort(char.tp); // absolute TP for target
        client.send(tgtWriter);
        // Check if player died
        if (char.hp <= 0) {
            this.handlePlayerDeath(client);
        }
    }
    // ─── Player Death ──────────────────────────────────────────────────────────
    /**
     * Handle player death — send death packet, respawn at home.
     */
    handlePlayerDeath(client) {
        const char = client.character;
        if (!char)
            return;
        // Get spawn point
        const spawnPoint = this.server.configLoader.getSpawnPoint(char.level);
        const respawnMap = spawnPoint?.map || this.server.config.character.defaultMap;
        const respawnX = spawnPoint?.x || this.server.config.character.defaultX;
        const respawnY = spawnPoint?.y || this.server.config.character.defaultY;
        // Experience loss
        const expLoss = Math.floor(char.exp * (this.server.configLoader.formulas.expLoss || 0.05));
        char.exp = Math.max(0, char.exp - expLoss);
        // Announce death to players on old map
        for (const [, otherClient] of this.server.clients) {
            if (otherClient.id === client.id)
                continue;
            if (otherClient.state !== ClientState.Playing)
                continue;
            if (otherClient.character?.mapId !== char.mapId)
                continue;
            const writer = new EoWriter();
            writer.addByte(0x04); // PacketAction.Remove
            writer.addByte(0x11); // PacketFamily.Players
            writer.addShort(client.id);
            otherClient.send(writer);
        }
        // Respawn player
        const oldMap = char.mapId;
        char.mapId = respawnMap;
        char.x = respawnX;
        char.y = respawnY;
        char.hp = char.maxHp;
        char.tp = char.maxTp;
        // Send death/respawn packet to player
        const writer = new EoWriter();
        writer.addByte(0x02); // PacketAction.Reply
        writer.addByte(0x1D); // PacketFamily.Recover
        writer.addInt(char.exp);
        writer.addShort(char.karma);
        writer.addChar(char.level);
        client.send(writer);
        // Send warp to respawn location
        const warpWriter = new EoWriter();
        warpWriter.addByte(0x01); // PacketAction.Request
        warpWriter.addByte(0x1C); // PacketFamily.Warp
        warpWriter.addShort(respawnMap);
        warpWriter.addChar(respawnX);
        warpWriter.addChar(respawnY);
        client.send(warpWriter);
        Logger.log('NPC', ` ${char.name} died, lost ${expLoss} exp, respawning at map ${respawnMap} (${respawnX},${respawnY})`);
    }
    // ─── NPC Death & Drops ─────────────────────────────────────────────────────
    /**
     * Handle NPC death from player damage.
     * etheos: NPC::Killed — PACKET_NPC, PACKET_SPEC (or PACKET_ACCEPT if level-up)
     */
    killNpc(map, npc, killerClient, damage) {
        const char = killerClient.character;
        if (!char)
            return;
        npc.alive = false;
        npc.respawnCounter = npc.respawnTime || 60;
        const enfData = this.server.gameData.getNpc(npc.id);
        // Award experience
        let expGain = 0;
        if (enfData) {
            expGain = enfData.experience || 0;
            char.exp += expGain;
        }
        // Cap exp
        const maxExp = 2000000000;
        char.exp = Math.min(char.exp, maxExp);
        // Check level up BEFORE building packets
        let levelUp = false;
        const expFormula = this.server.configLoader.formulas.expFormula || 'level * level * 100';
        const expNeeded = Math.max(1, new Function('level', 'return ' + expFormula)(char.level));
        if (char.exp >= expNeeded && char.level < 200) {
            levelUp = true;
            char.level++;
            char.statpoints += 3;
            char.skillpoints += 1;
            // TODO: Recalculate stats
        }
        // Process single drop (etheos: at most one drop item per kill)
        let dropUID = 0, dropID = 0, dropAmount = 0;
        const drops = this.server.configLoader.drops.get(npc.id);
        if (drops) {
            for (const drop of drops) {
                const roll = Math.random() * 100;
                if (roll < drop.rate) {
                    const amount = randInt(drop.minAmount, drop.maxAmount);
                    dropUID = map.addGroundItem(drop.itemId, amount, npc.x, npc.y, killerClient.id);
                    dropID = drop.itemId;
                    dropAmount = amount;
                    break; // etheos: only one drop
                }
            }
        }
        // Send kill packet to all players on map
        // etheos format: PACKET_NPC, PACKET_SPEC (or PACKET_ACCEPT if level-up for that character)
        for (const [, client] of this.server.clients) {
            if (client.state !== ClientState.Playing)
                continue;
            if (client.character?.mapId !== map.id)
                continue;
            const isKiller = client.id === killerClient.id;
            const writer = new EoWriter();
            // If this is the killer AND they leveled up, use NPC:Accept
            if (isKiller && levelUp) {
                writer.addByte(PacketAction.Accept);
            }
            else {
                writer.addByte(PacketAction.Spec);
            }
            writer.addByte(PacketFamily.Npc);
            // Killer info
            writer.addShort(killerClient.id);
            writer.addChar(char.direction);
            writer.addShort(npc.index); // SHORT, not CHAR
            // Drop info
            writer.addShort(dropUID); // 0 if no drop
            writer.addShort(dropID); // 0 if no drop
            writer.addChar(npc.x); // drop x
            writer.addChar(npc.y); // drop y
            writer.addInt(dropAmount); // 0 if no drop
            writer.addThree(damage); // damage dealt
            // Exp only for the killer
            if (isKiller) {
                writer.addInt(char.exp);
            }
            // Level-up stats (only for killer, only if leveled up)
            if (isKiller && levelUp) {
                writer.addChar(char.level);
                writer.addShort(char.statpoints);
                writer.addShort(char.skillpoints);
                writer.addShort(char.maxHp);
                writer.addShort(char.maxTp);
                writer.addShort(0); // maxSp
            }
            client.send(writer);
        }
        // Level-up announcement to other players (etheos: PACKET_ITEM, PACKET_ACCEPT)
        if (levelUp) {
            const lvlWriter = new EoWriter();
            lvlWriter.addByte(PacketAction.Accept);
            lvlWriter.addByte(PacketFamily.Item);
            lvlWriter.addShort(killerClient.id);
            for (const [, c] of this.server.clients) {
                if (c.id === killerClient.id)
                    continue;
                if (c.state !== ClientState.Playing)
                    continue;
                if (c.character?.mapId !== map.id)
                    continue;
                c.send(lvlWriter);
            }
        }
        Logger.log('NPC', ' ' + char.name + ' killed NPC ' + npc.id + ' (index ' + npc.index + '), gained ' + expGain + ' exp' + (levelUp ? ' [LEVEL UP -> ' + char.level + ']' : ''));
    }
    // ─── Respawn ───────────────────────────────────────────────────────────────
    respawnNpc(map, npc) {
        const enfData = this.server.gameData.getNpc(npc.id);
        npc.hp = enfData?.hp || 10;
        npc.maxHp = enfData?.hp || 10;
        // etheos: try random spawn within ±2 tiles of spawn point, 200 attempts
        let placed = false;
        for (let i = 0; i < 200; i++) {
            if (i === 0) {
                npc.x = npc.spawnX;
                npc.y = npc.spawnY;
            }
            else {
                npc.x = npc.spawnX + randInt(-2, 2);
                npc.y = npc.spawnY + randInt(-2, 2);
            }
            // Check walkability (basic bounds + tile check)
            if (npc.x >= 0 && npc.y >= 0 &&
                npc.x < (map.width || 256) && npc.y < (map.height || 256)) {
                placed = true;
                break;
            }
        }
        if (!placed) {
            // Fallback to exact spawn
            npc.x = npc.spawnX;
            npc.y = npc.spawnY;
        }
        npc.direction = randInt(0, 3);
        npc.alive = true;
        // etheos: PACKET_RANGE, PACKET_REPLY for NPC spawn
        // AddChar(0), AddByte(255), AddChar(index), AddShort(id), AddChar(x), AddChar(y), AddChar(direction)
        for (const [, client] of this.server.clients) {
            if (client.state !== ClientState.Playing)
                continue;
            if (client.character?.mapId !== map.id)
                continue;
            const writer = new EoWriter();
            writer.addByte(PacketAction.Reply);
            writer.addByte(PacketFamily.Range);
            writer.addChar(0); // empty character list
            writer.addByte(255); // break
            writer.addChar(npc.index);
            writer.addShort(npc.id);
            writer.addChar(npc.x);
            writer.addChar(npc.y);
            writer.addChar(npc.direction);
            client.send(writer);
        }
    }
    // ─── NPC Speech ────────────────────────────────────────────────────────────
    trySpeech(map, npc) {
        const speechConfig = this.server.configLoader.speech.get(npc.id);
        if (!speechConfig)
            return;
        if (Math.random() * 100 > speechConfig.chance)
            return;
        if (speechConfig.phrases.length === 0)
            return;
        const phrase = speechConfig.phrases[randInt(0, speechConfig.phrases.length - 1)];
        // Broadcast NPC chat to players on map
        for (const [, client] of this.server.clients) {
            if (client.state !== ClientState.Playing)
                continue;
            if (client.character?.mapId !== map.id)
                continue;
            const writer = new EoWriter();
            writer.addByte(0x03); // PacketAction.Player
            writer.addByte(0x07); // PacketFamily.Npc (just use generic for speech)
            writer.addChar(npc.index);
            writer.addString(phrase);
            client.send(writer);
        }
    }
}
