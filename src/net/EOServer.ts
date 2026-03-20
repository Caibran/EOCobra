import * as net from 'node:net';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { EOClient, ClientState } from './EOClient.js';
import { PacketHandler } from './PacketHandler.js';
import { DB } from '../db/Database.js';
import { GameData } from '../game/GameData.js';
import { MapManager } from '../game/MapManager.js';
import { ConfigLoader } from '../game/ConfigLoader.js';
import { NpcAI } from '../game/NpcAI.js';
import { AdminCommands } from '../commands/AdminCommands.js';
import { Logger } from '../utils/Logger.js';
import { EoWriter } from 'eolib';

// Import all handlers to trigger registration
import '../handlers/Init.js';
import '../handlers/Connection.js';
import '../handlers/Account.js';
import '../handlers/Login.js';
import '../handlers/Welcome.js';
import '../handlers/Character.js';
import '../handlers/Walk.js';
import '../handlers/Talk.js';
import '../handlers/Face.js';
import '../handlers/Attack.js';
import '../handlers/Item.js';
import '../handlers/Paperdoll.js';
import '../handlers/Shop.js';
import '../handlers/Warp.js';
import '../handlers/Trade.js';
import '../handlers/Spell.js';
import '../handlers/StatSkill.js';
import '../handlers/Sit.js';
import '../handlers/Party.js';
import '../handlers/Guild.js';
import '../handlers/Door.js';
import '../handlers/Emote.js';
import '../handlers/Refresh.js';
import '../handlers/Bank.js';
import '../handlers/Chest.js';
import '../handlers/Locker.js';
import '../handlers/Book.js';
import '../handlers/Chair.js';
import '../handlers/Global.js';
import '../handlers/Message.js';
import '../handlers/Players.js';
import '../handlers/Barber.js';
import '../handlers/Citizen.js';
import '../handlers/Jukebox.js';
import '../handlers/Board.js';
import '../handlers/Quest.js';
import '../handlers/Marriage.js';
import '../handlers/Priest.js';
import '../handlers/AdminInteract.js';
import '../handlers/Internal.js';

export interface ServerConfig {
    server: { host: string; port: number };
    rates: { tickRate: number; pingRate: number; hangupDelay: number };
    limits: Record<string, number>;
    version: { major: number; minor: number; patch: number; check: boolean };
    character: Record<string, number>;
    database: { path: string };
    data: { pubDir: string; mapsDir: string };
    timestamps: Record<string, number | boolean>;
}

/**
 * Main TCP game server.
 * Manages client connections, main tick loop, pinging, and action queue dispatch.
 */
export class EOServer {
    public readonly config: ServerConfig;
    public readonly handler: PacketHandler;
    public readonly db: DB;
    public readonly gameData: GameData;
    public readonly mapManager: MapManager;
    public readonly configLoader: ConfigLoader;
    public readonly npcAI: NpcAI;
    public readonly adminCommands: AdminCommands;
    public readonly clients: Map<number, EOClient> = new Map();
    public readonly startTime: number = Date.now();

    private server: net.Server;
    private nextClientId = 1;
    private tickInterval: ReturnType<typeof setInterval> | null = null;
    private pingInterval: ReturnType<typeof setInterval> | null = null;

    // Connection tracking
    private connectionsByIP: Map<string, number> = new Map();
    private lastConnectionTime: Map<string, number> = new Map();

    constructor(config: ServerConfig) {
        this.config = config;
        this.handler = PacketHandler.instance;
        this.db = new DB(path.resolve(config.database.path));
        this.gameData = new GameData(
            path.resolve(config.data.pubDir),
            path.resolve(config.data.mapsDir),
        );
        this.mapManager = new MapManager(this.gameData);
        this.configLoader = new ConfigLoader(path.resolve('config'));
        this.npcAI = new NpcAI(this);
        this.adminCommands = new AdminCommands(this);
        this.server = net.createServer((socket) => this.onConnection(socket));
    }

    /**
     * Start the TCP server and begin the tick loop.
     */
    start(): void {
        // Load game data files
        this.gameData.loadPubFiles();

        // Load JSON configs (shops, drops, skills, home, speech, formulas)
        this.configLoader.loadAll();

        // Preload default map and init NPC HP
        const defaultMap = this.config.character.defaultMap || 192;
        const defMap = this.mapManager.get(defaultMap);
        if (defMap) {
            for (const npc of defMap.npcs) {
                const enfData = this.gameData.getNpc(npc.id);
                if (enfData) {
                    npc.hp = enfData.hp;
                    npc.maxHp = enfData.hp;
                }
            }
        }

        // Count map files available
        const mapsPath = path.resolve(this.config.data.mapsDir);
        let mapCount = 0;
        try {
            const files = fs.readdirSync(mapsPath);
            mapCount = files.filter(f => f.endsWith('.emf')).length;
        } catch { }

        // ── Print organized startup display ──

        Logger.startupSection('PUB FILES', [
            ['Items (EIF)', this.gameData.eif?.items.length ?? 0],
            ['NPCs (ENF)', this.gameData.enf?.npcs.length ?? 0],
            ['Spells (ESF)', this.gameData.esf?.skills.length ?? 0],
            ['Classes (ECF)', this.gameData.ecf?.classes.length ?? 0],
        ]);

        Logger.startupSection('GAME DATA', [
            ['Maps', mapCount],
            ['Shops', this.configLoader.shops.size],
            ['Drop Tables', this.configLoader.drops.size],
            ['Skill Masters', this.configLoader.skills.size],
            ['Spawn Points', this.configLoader.spawnPoints.size],
            ['NPC Speech', this.configLoader.speech.size],
        ]);

        Logger.startupSection('DATABASE', [
            ['Accounts', this.db.countAccounts()],
            ['Characters', this.db.countCharacters()],
            ['Guilds', this.db.countGuilds()],
        ]);

        const { host, port } = this.config.server;

        this.server.listen(port, host, () => {
            Logger.ready(host, port, this.config.rates.tickRate, this.config.rates.pingRate);
        });

        // Main tick loop — pump action queues
        this.tickInterval = setInterval(() => this.tick(), this.config.rates.tickRate);

        // Ping loop — keepalive
        this.pingInterval = setInterval(() => this.pingAll(), this.config.rates.pingRate);
    }

    /**
     * Handle a new TCP connection.
     */
    private onConnection(socket: net.Socket): void {
        const remoteAddr = socket.remoteAddress || 'unknown';
        const now = Date.now();

        // Reconnect throttle
        const lastTime = this.lastConnectionTime.get(remoteAddr) || 0;
        if (now - lastTime < this.config.limits.ipReconnectLimit) {
            Logger.warn('NET', `Rejected (reconnect too fast): ${remoteAddr}`);
            socket.destroy();
            return;
        }
        this.lastConnectionTime.set(remoteAddr, now);

        // Max connections per IP
        const ipCount = this.connectionsByIP.get(remoteAddr) || 0;
        if (ipCount >= this.config.limits.maxConnectionsPerIP) {
            Logger.warn('NET', `Rejected (too many connections): ${remoteAddr}`);
            socket.destroy();
            return;
        }
        this.connectionsByIP.set(remoteAddr, ipCount + 1);

        // Create EOClient
        const clientId = this.nextClientId++;
        const client = new EOClient(clientId, socket, this);

        this.clients.set(clientId, client);
        Logger.dim('NET', `Client #${clientId} connected from ${remoteAddr}`);

        socket.on('close', () => {
            this.onDisconnect(client);
        });

        socket.on('error', (err) => {
            Logger.error('NET', `Client #${clientId} error: ${err.message}`);
            client.close();
        });

        // Start timeout for uninitialized clients
        setTimeout(() => {
            if (client.state === ClientState.Uninitialized) {
                Logger.dim('NET', `Client #${clientId} timed out (uninitialized)`);
                client.close();
            }
        }, this.config.rates.hangupDelay);
    }

    /**
     * Handle client disconnect.
     */
    private onDisconnect(client: EOClient): void {
        const remoteAddr = client.remoteAddress;
        this.clients.delete(client.id);

        const ipCount = this.connectionsByIP.get(remoteAddr) || 1;
        if (ipCount <= 1) {
            this.connectionsByIP.delete(remoteAddr);
        } else {
            this.connectionsByIP.set(remoteAddr, ipCount - 1);
        }

        // Auto-save character state on disconnect
        if (client.state === ClientState.Playing && client.character) {
            this.saveCharacter(client);

            // Announce departure to other players on same map
            for (const [, otherClient] of this.clients) {
                if (otherClient.state !== ClientState.Playing) continue;
                if (otherClient.character?.mapId !== client.character.mapId) continue;

                const writer = new EoWriter();
                writer.addByte(0x04); // PacketAction.Remove
                writer.addByte(0x11); // PacketFamily.Players
                writer.addShort(client.id);
                // Don't use otherClient.send here since it adds framing
                // Use the raw send method
                otherClient.send(writer);
            }
        }

        Logger.dim('NET', `Client #${client.id} disconnected`);
    }

    /**
     * Save character state to database.
     */
    saveCharacter(client: EOClient): void {
        const char = client.character;
        if (!char) return;

        this.db.saveCharacter({
            id: char.id,
            account_id: 0,
            name: char.name,
            level: char.level,
            exp: char.exp || 0,
            gender: char.gender,
            hairstyle: char.hairstyle,
            haircolor: char.haircolor,
            race: char.race,
            admin: char.admin,
            class_id: char.clas || 0,
            map_id: char.mapId,
            x: char.x,
            y: char.y,
            direction: char.direction,
            hp: char.hp,
            max_hp: char.maxHp,
            tp: char.tp,
            max_tp: char.maxTp,
            str: char.str,
            intl: char.intl,
            wis: char.wis,
            agi: char.agi,
            con: char.con,
            cha: char.cha,
            statpoints: char.statpoints,
            skillpoints: char.skillpoints,
            karma: char.karma,
            usage: char.usage || 0,
            sitting: char.sitting,
            hidden: char.hidden ? 1 : 0,
            title: char.title || '',
            partner: char.partner || '',
            guild_name: char.guildName || '',
            guild_rank: char.guildRank || '',
            guild_tag: char.guildTag || '   ',
            guild_rank_num: char.guildRankNum || 0,
            goldbank: char.goldbank || 0,
            bankmax: char.bankmax || 0,
            home: char.home || '',
            fiance: char.fiance || '',
            created_at: '',
        });

        Logger.dim('SERVER', `Saved character: ${char.name}`);
    }

    /**
     * Save all online characters and shut down.
     */
    shutdown(): void {
        let savedCount = 0;
        for (const [, client] of this.clients) {
            if (client.state === ClientState.Playing) {
                this.saveCharacter(client);
                savedCount++;
            }
            client.close();
        }
        this.db.close();
        if (this.tickInterval) clearInterval(this.tickInterval);
        if (this.pingInterval) clearInterval(this.pingInterval);
        this.server.close();
        Logger.shutdownBanner(savedCount);
    }

    /**
     * Main tick — pump action queues for all connected clients.
     */
    private tick(): void {
        for (const [, client] of this.clients) {
            client.pumpActionQueue();
        }

        // NPC AI tick — movement, aggro, combat, speech, respawns
        this.npcAI.tick();
    }

    /**
     * Send keepalive pings to all initialized clients.
     */
    private pingAll(): void {
        for (const [, client] of this.clients) {
            if (client.state >= ClientState.Initialized) {
                client.ping();
            }
        }
    }

    /**
     * Count connections from a specific HDID.
     */
    countByHDID(hdid: number, remoteAddr: string): number {
        let count = 0;
        for (const [, c] of this.clients) {
            if (c.hdid === hdid && c.remoteAddress === remoteAddr) {
                count++;
            }
        }
        return count;
    }
}
