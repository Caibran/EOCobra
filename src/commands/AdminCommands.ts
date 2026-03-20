import { Logger } from '../utils/Logger.js';
import { EoWriter, PacketFamily, PacketAction } from 'eolib';
import { EOClient, ClientState } from '../net/EOClient.js';
import type { EOServer } from '../net/EOServer.js';
import { randInt } from '../utils/hash.js';

/**
 * Admin command dispatcher.
 * etheos: commands start with $ in public chat, dispatched via World::Command.
 *
 * Admin levels: 0=Player, 1=Light Guide, 2=Guardian, 3=GM, 4=HGM
 */
export class AdminCommands {
    private server: EOServer;

    constructor(server: EOServer) {
        this.server = server;
    }

    /**
     * Handle a $ command from a player.
     * Returns true if the command was handled.
     */
    handle(client: EOClient, message: string): boolean {
        if (!message.startsWith('$') || !client.character) return false;

        const parts = message.substring(1).trim().split(/\s+/);
        const command = parts[0]?.toLowerCase();
        const args = parts.slice(1);

        if (!command) return false;

        const adminLevel = client.character.admin || 0;

        // Check access
        if (!this.server.configLoader.canUseCommand(command, adminLevel)) {
            this.serverMsg(client, 'You do not have permission to use this command.');
            return true;
        }

        switch (command) {
            // ── Informational ─────────────────────────────────────────────────
            case 'info': return this.cmdInfo(client, args);
            case 'uptime': return this.cmdUptime(client);

            // ── Map/Player Control ────────────────────────────────────────────
            case 'kick': return this.cmdKick(client, args, false);
            case 'skick': return this.cmdKick(client, args, true);
            case 'warp': return this.cmdWarp(client, args);
            case 'warptome': return this.cmdWarpToMe(client, args);
            case 'warpmeto': return this.cmdWarpMeTo(client, args);

            // ── Debug ─────────────────────────────────────────────────────────
            case 'sitem': return this.cmdSItem(client, args);
            case 'ditem': return this.cmdDItem(client, args);
            case 'snpc': return this.cmdSNpc(client, args);
            case 'dnpc': return this.cmdDNpc(client, args);

            // ── Character Modification ────────────────────────────────────────
            case 'setlevel': return this.cmdSetStat(client, args, 'level');
            case 'setexp': return this.cmdSetStat(client, args, 'exp');
            case 'setstr': return this.cmdSetStat(client, args, 'str');
            case 'setint': return this.cmdSetStat(client, args, 'intl');
            case 'setwis': return this.cmdSetStat(client, args, 'wis');
            case 'setagi': return this.cmdSetStat(client, args, 'agi');
            case 'setcon': return this.cmdSetStat(client, args, 'con');
            case 'setcha': return this.cmdSetStat(client, args, 'cha');
            case 'setstatpoints': return this.cmdSetStat(client, args, 'statpoints');
            case 'setskillpoints': return this.cmdSetStat(client, args, 'skillpoints');
            case 'setadmin': return this.cmdSetAdmin(client, args);
            case 'setclass': return this.cmdSetStat(client, args, 'class_id');
            case 'setkarma': return this.cmdSetStat(client, args, 'karma');

            // ── Server Control ────────────────────────────────────────────────
            case 'shutdown': return this.cmdShutdown(client);
            case 'rehash': return this.cmdRehash(client);

            // ── Novelty ───────────────────────────────────────────────────────
            case 'quake': return this.cmdQuake(client, args);

            default:
                this.serverMsg(client, `Unknown command: ${command}`);
                return true;
        }
    }

    // ─── Helpers ──────────────────────────────────────────────────────────────

    /**
     * Send a server message to a single player.
     * etheos: Talk_Server — sends server-message to the character.
     */
    private serverMsg(client: EOClient, message: string): void {
        const writer = new EoWriter();
        writer.addByte(PacketAction.Server);
        writer.addByte(PacketFamily.Talk);
        writer.addString(message);
        client.send(writer);
    }

    /**
     * Find a playing client by character name.
     */
    private findPlayer(name: string): EOClient | undefined {
        const lower = name.toLowerCase();
        for (const [, c] of this.server.clients) {
            if (c.state === ClientState.Playing && c.character?.name === lower) {
                return c;
            }
        }
        return undefined;
    }

    // ─── Command Implementations ──────────────────────────────────────────────

    private cmdInfo(client: EOClient, args: string[]): boolean {
        if (args.length < 1) {
            this.serverMsg(client, 'Usage: $info <character>');
            return true;
        }
        const target = this.findPlayer(args[0]);
        if (!target || !target.character) {
            this.serverMsg(client, 'Character not found.');
            return true;
        }
        const c = target.character;
        this.serverMsg(client, `[${c.name}] Level: ${c.level}, Exp: ${c.exp}, Admin: ${c.admin}, Map: ${c.mapId} (${c.x},${c.y}), HP: ${c.hp}/${c.maxHp}, TP: ${c.tp}/${c.maxTp}`);
        this.serverMsg(client, `Stats — STR:${c.str} INT:${c.intl} WIS:${c.wis} AGI:${c.agi} CON:${c.con} CHA:${c.cha} StatPts:${c.statpoints} SkillPts:${c.skillpoints}`);
        return true;
    }

    private cmdUptime(client: EOClient): boolean {
        const uptimeMs = Date.now() - (this.server as any).startTime;
        const hours = Math.floor(uptimeMs / 3600000);
        const minutes = Math.floor((uptimeMs % 3600000) / 60000);
        const seconds = Math.floor((uptimeMs % 60000) / 1000);
        this.serverMsg(client, `Server uptime: ${hours}h ${minutes}m ${seconds}s`);
        return true;
    }

    private cmdKick(client: EOClient, args: string[], silent: boolean): boolean {
        if (args.length < 1) {
            this.serverMsg(client, 'Usage: $kick <character>');
            return true;
        }
        const target = this.findPlayer(args[0]);
        if (!target || !target.character) {
            this.serverMsg(client, 'Character not found.');
            return true;
        }

        if (!silent) {
            // Announce
            this.serverMsg(target, 'You have been disconnected by an admin.');
        }

        Logger.log('ADMIN', `${client.character!.name} kicked ${target.character.name}${silent ? ' (silent)' : ''}`);
        target.close();
        this.serverMsg(client, `${args[0]} has been kicked.`);
        return true;
    }

    private cmdWarp(client: EOClient, args: string[]): boolean {
        if (args.length < 3) {
            this.serverMsg(client, 'Usage: $warp <map> <x> <y>');
            return true;
        }
        const mapId = parseInt(args[0]);
        const x = parseInt(args[1]);
        const y = parseInt(args[2]);

        if (isNaN(mapId) || isNaN(x) || isNaN(y)) {
            this.serverMsg(client, 'Invalid arguments.');
            return true;
        }

        const char = client.character!;
        char.mapId = mapId;
        char.x = x;
        char.y = y;

        // Send warp request to client
        const writer = new EoWriter();
        writer.addByte(PacketAction.Request);
        writer.addByte(PacketFamily.Warp);
        writer.addShort(mapId);
        writer.addChar(x);
        writer.addChar(y);
        client.send(writer);

        Logger.log('ADMIN', `${char.name} warped to map ${mapId} (${x},${y})`);
        return true;
    }

    private cmdWarpToMe(client: EOClient, args: string[]): boolean {
        if (args.length < 1) {
            this.serverMsg(client, 'Usage: $warptome <character>');
            return true;
        }
        const target = this.findPlayer(args[0]);
        if (!target || !target.character) {
            this.serverMsg(client, 'Character not found.');
            return true;
        }

        const char = client.character!;
        target.character.mapId = char.mapId;
        target.character.x = char.x;
        target.character.y = char.y;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Request);
        writer.addByte(PacketFamily.Warp);
        writer.addShort(char.mapId);
        writer.addChar(char.x);
        writer.addChar(char.y);
        target.send(writer);

        this.serverMsg(client, `Warped ${args[0]} to your position.`);
        Logger.log('ADMIN', `${char.name} warped ${target.character.name} to their position`);
        return true;
    }

    private cmdWarpMeTo(client: EOClient, args: string[]): boolean {
        if (args.length < 1) {
            this.serverMsg(client, 'Usage: $warpmeto <character>');
            return true;
        }
        const target = this.findPlayer(args[0]);
        if (!target || !target.character) {
            this.serverMsg(client, 'Character not found.');
            return true;
        }

        const tChar = target.character;
        client.character!.mapId = tChar.mapId;
        client.character!.x = tChar.x;
        client.character!.y = tChar.y;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Request);
        writer.addByte(PacketFamily.Warp);
        writer.addShort(tChar.mapId);
        writer.addChar(tChar.x);
        writer.addChar(tChar.y);
        client.send(writer);

        this.serverMsg(client, `Warped to ${args[0]}'s position.`);
        Logger.log('ADMIN', `${client.character!.name} warped to ${tChar.name}`);
        return true;
    }

    private cmdSItem(client: EOClient, args: string[]): boolean {
        if (args.length < 1) {
            this.serverMsg(client, 'Usage: $sitem <id> [amount]');
            return true;
        }
        const itemId = parseInt(args[0]);
        const amount = Math.max(1, parseInt(args[1] || '1'));

        if (isNaN(itemId)) {
            this.serverMsg(client, 'Invalid item ID.');
            return true;
        }

        const char = client.character!;

        // Add to inventory
        const existing = char.inventory.find((i: any) => i.item_id === itemId);
        if (existing) {
            existing.amount += amount;
        } else {
            char.inventory.push({ item_id: itemId, amount });
        }

        // Save to DB
        const totalAmount = existing ? existing.amount : amount;
        this.server.db.setInventoryItem(char.id, itemId, totalAmount);

        // etheos SpawnItem: PACKET_ITEM, PACKET_GET (same as picking up from ground)
        // AddShort(0/*uid*/), AddShort(id), AddThree(amount), AddChar(weight), AddChar(maxweight)
        const writer = new EoWriter();
        writer.addByte(PacketAction.Get);
        writer.addByte(PacketFamily.Item);
        writer.addShort(0);            // UID = 0 (not from ground)
        writer.addShort(itemId);
        writer.addThree(amount);
        writer.addChar(char.weight);
        writer.addChar(char.maxWeight);
        client.send(writer);

        this.serverMsg(client, `Spawned ${amount}x item ${itemId}.`);
        Logger.log('ADMIN', `${char.name} spawned ${amount}x item ${itemId}`);
        return true;
    }

    private cmdDItem(client: EOClient, args: string[]): boolean {
        if (args.length < 1) {
            this.serverMsg(client, 'Usage: $ditem <id> [amount [x y]]');
            return true;
        }
        const itemId = parseInt(args[0]);
        const amount = Math.max(1, parseInt(args[1] || '1'));
        const x = args.length >= 4 ? parseInt(args[2]) : client.character!.x;
        const y = args.length >= 4 ? parseInt(args[3]) : client.character!.y;

        if (isNaN(itemId)) {
            this.serverMsg(client, 'Invalid item ID.');
            return true;
        }

        const map = this.server.mapManager.get(client.character!.mapId);
        if (!map) return true;

        map.addGroundItem(itemId, amount, x, y, client.id);
        this.serverMsg(client, `Dropped ${amount}x item ${itemId} at (${x},${y}).`);
        Logger.log('ADMIN', `${client.character!.name} dropped ${amount}x item ${itemId} at (${x},${y})`);
        return true;
    }

    private cmdSNpc(client: EOClient, args: string[]): boolean {
        if (args.length < 1) {
            this.serverMsg(client, 'Usage: $snpc <id> [amount]');
            return true;
        }
        const npcId = parseInt(args[0]);
        const amount = Math.max(1, parseInt(args[1] || '1'));

        if (isNaN(npcId)) {
            this.serverMsg(client, 'Invalid NPC ID.');
            return true;
        }

        const map = this.server.mapManager.get(client.character!.mapId);
        if (!map) return true;

        const enfData = this.server.gameData.getNpc(npcId);
        if (!enfData) {
            this.serverMsg(client, `NPC ${npcId} not found in ENF data.`);
            return true;
        }

        for (let i = 0; i < amount; i++) {
            const npcIndex = map.npcs.length;
            map.npcs.push({
                id: npcId,
                index: npcIndex,
                x: client.character!.x,
                y: client.character!.y,
                spawnX: client.character!.x,
                spawnY: client.character!.y,
                direction: randInt(0, 3),
                hp: enfData.hp || 10,
                maxHp: enfData.hp || 10,
                alive: true,
                respawnTime: 30,
                respawnCounter: 0,
                spawnType: 7, // temporary
                lastAct: Date.now(),
            });

            // Broadcast spawn
            for (const [, c] of this.server.clients) {
                if (c.state !== ClientState.Playing) continue;
                if (c.character?.mapId !== map.id) continue;

                const writer = new EoWriter();
                writer.addByte(PacketAction.Reply);
                writer.addByte(PacketFamily.Range);
                writer.addChar(0);
                writer.addByte(255);
                writer.addChar(npcIndex);
                writer.addShort(npcId);
                writer.addChar(client.character!.x);
                writer.addChar(client.character!.y);
                writer.addChar(0);
                c.send(writer);
            }
        }

        this.serverMsg(client, `Spawned ${amount}x NPC ${npcId}.`);
        Logger.log('ADMIN', `${client.character!.name} spawned ${amount}x NPC ${npcId}`);
        return true;
    }

    private cmdDNpc(client: EOClient, args: string[]): boolean {
        const map = this.server.mapManager.get(client.character!.mapId);
        if (!map) return true;

        let killed = 0;
        for (const npc of map.npcs) {
            if (npc.alive) {
                npc.alive = false;
                npc.hp = 0;
                npc.respawnCounter = npc.respawnTime || 30;
                killed++;

                // Broadcast NPC death
                for (const [, c] of this.server.clients) {
                    if (c.state !== ClientState.Playing) continue;
                    if (c.character?.mapId !== map.id) continue;

                    const writer = new EoWriter();
                    writer.addByte(PacketAction.Spec);
                    writer.addByte(PacketFamily.Npc);
                    writer.addShort(client.id);
                    writer.addChar(client.character!.direction);
                    writer.addShort(npc.index);
                    writer.addShort(0); // drop uid
                    writer.addShort(0); // drop id
                    writer.addChar(npc.x);
                    writer.addChar(npc.y);
                    writer.addInt(0);   // drop amount
                    writer.addThree(0); // damage
                    c.send(writer);
                }
            }
        }

        this.serverMsg(client, `Killed ${killed} NPCs on the map.`);
        Logger.log('ADMIN', `${client.character!.name} killed ${killed} NPCs`);
        return true;
    }

    private cmdSetStat(client: EOClient, args: string[], stat: string): boolean {
        if (args.length < 2) {
            this.serverMsg(client, `Usage: $set${stat} <character> <value>`);
            return true;
        }
        const target = this.findPlayer(args[0]);
        if (!target || !target.character) {
            this.serverMsg(client, 'Character not found.');
            return true;
        }

        const value = parseInt(args[1]);
        if (isNaN(value)) {
            this.serverMsg(client, 'Invalid value.');
            return true;
        }

        const c = target.character;

        switch (stat) {
            case 'level': c.level = value; break;
            case 'exp': c.exp = value; break;
            case 'str': c.str = value; break;
            case 'intl': c.intl = value; break;
            case 'wis': c.wis = value; break;
            case 'agi': c.agi = value; break;
            case 'con': c.con = value; break;
            case 'cha': c.cha = value; break;
            case 'statpoints': c.statpoints = value; break;
            case 'skillpoints': c.skillpoints = value; break;
            case 'class_id': c.classId = value; break;
            case 'karma': c.karma = value; break;
        }

        // Send stat update to target (Recover:Reply)
        const writer = new EoWriter();
        writer.addByte(PacketAction.Reply);
        writer.addByte(PacketFamily.Recover);
        writer.addInt(c.exp);
        writer.addShort(c.karma);
        writer.addChar(c.level);
        writer.addShort(c.statpoints);
        writer.addShort(c.skillpoints);
        writer.addShort(c.maxHp);
        writer.addShort(c.maxTp);
        writer.addShort(0); // maxSp
        target.send(writer);

        this.serverMsg(client, `Set ${args[0]}'s ${stat} to ${value}.`);
        Logger.log('ADMIN', `${client.character!.name} set ${target.character.name}'s ${stat} to ${value}`);
        return true;
    }

    private cmdSetAdmin(client: EOClient, args: string[]): boolean {
        if (args.length < 2) {
            this.serverMsg(client, 'Usage: $setadmin <character> <level>');
            return true;
        }
        const target = this.findPlayer(args[0]);
        if (!target || !target.character) {
            this.serverMsg(client, 'Character not found.');
            return true;
        }

        const value = parseInt(args[1]);
        if (isNaN(value) || value < 0 || value > 4) {
            this.serverMsg(client, 'Admin level must be 0-4.');
            return true;
        }

        target.character.admin = value;
        this.server.db.setCharacterAdmin(target.character.id, value);

        this.serverMsg(client, `Set ${args[0]}'s admin level to ${value}.`);
        Logger.log('ADMIN', `${client.character!.name} set ${target.character.name}'s admin to ${value}`);
        return true;
    }

    private cmdShutdown(client: EOClient): boolean {
        this.serverMsg(client, 'Server shutting down...');
        Logger.log('ADMIN', `${client.character!.name} initiated server shutdown`);

        // Notify all players
        for (const [, c] of this.server.clients) {
            if (c.state === ClientState.Playing) {
                this.serverMsg(c, 'Server is shutting down.');
            }
        }

        setTimeout(() => process.exit(0), 2000);
        return true;
    }

    private cmdRehash(client: EOClient): boolean {
        this.server.configLoader.loadAll();
        this.serverMsg(client, 'Configuration reloaded.');
        Logger.log('ADMIN', `${client.character!.name} reloaded configuration`);
        return true;
    }

    private cmdQuake(client: EOClient, args: string[]): boolean {
        const strength = Math.min(8, Math.max(1, parseInt(args[0] || '5')));

        // Broadcast quake effect to all players on map
        for (const [, c] of this.server.clients) {
            if (c.state !== ClientState.Playing) continue;
            if (c.character?.mapId !== client.character!.mapId) continue;

            const writer = new EoWriter();
            writer.addByte(PacketAction.Player);
            writer.addByte(PacketFamily.Effect);
            writer.addChar(strength);
            c.send(writer);
        }

        this.serverMsg(client, `Earthquake! (strength: ${strength})`);
        Logger.log('ADMIN', `${client.character!.name} triggered quake (${strength})`);
        return true;
    }
}
