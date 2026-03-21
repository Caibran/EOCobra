import { MapTileSpec } from 'eolib';
import { ClientState } from '../net/EOClient.js';
/**
 * Tile spec values that block walking.
 */
const WALK_BLOCKED = new Set([
    MapTileSpec.Wall,
    MapTileSpec.Chest,
    MapTileSpec.BankVault,
    MapTileSpec.NpcBoundary,
    MapTileSpec.Edge,
    MapTileSpec.Board1,
    MapTileSpec.Board2,
    MapTileSpec.Board3,
    MapTileSpec.Board4,
    MapTileSpec.Board5,
    MapTileSpec.Board6,
    MapTileSpec.Board7,
    MapTileSpec.Board8,
    MapTileSpec.Jukebox,
]);
/**
 * Map tile specs where sitting is allowed.
 */
const CHAIR_TILES = new Set([
    MapTileSpec.ChairDown,
    MapTileSpec.ChairLeft,
    MapTileSpec.ChairRight,
    MapTileSpec.ChairUp,
    MapTileSpec.ChairDownRight,
    MapTileSpec.ChairUpLeft,
    MapTileSpec.ChairAll,
]);
/**
 * Manages a single loaded map — collision, warps, NPCs, ground items, and players.
 */
export class MapInstance {
    id;
    emf;
    width;
    height;
    // 2D collision grid: tileSpec[y][x] (or undefined = walkable)
    tileSpecs = new Map();
    // Warps indexed by "x,y"
    warps = new Map();
    // NPC instances
    npcs = [];
    // Ground items
    groundItems = [];
    nextItemUid = 1;
    constructor(id, emf) {
        this.id = id;
        this.emf = emf;
        // etheos: width = PacketProcessor::Number(buf[0]) + 1
        // eolib returns the decoded value without +1, so we add it here
        this.width = emf.width + 1;
        this.height = emf.height + 1;
        this.buildTileGrid();
        this.buildWarpGrid();
        this.spawnNpcs();
    }
    // ─── Tile Grid ─────────────────────────────────────────────────────────────
    buildTileGrid() {
        for (const row of this.emf.tileSpecRows) {
            for (const tile of row.tiles) {
                this.tileSpecs.set(`${tile.x},${row.y}`, tile.tileSpec);
            }
        }
    }
    /**
     * Get the tile spec at (x, y), or undefined if default (walkable).
     */
    getTileSpec(x, y) {
        return this.tileSpecs.get(`${x},${y}`);
    }
    /**
     * Check if a tile is walkable.
     */
    isWalkable(x, y) {
        if (x < 0 || y < 0 || x >= this.width || y >= this.height)
            return false;
        const spec = this.getTileSpec(x, y);
        if (spec === undefined)
            return true; // default = walkable
        return !WALK_BLOCKED.has(spec);
    }
    /**
     * Check if a position is occupied by another player.
     */
    isOccupiedByPlayer(x, y, excludeClientId, clients) {
        for (const [, c] of clients) {
            if (c.id === excludeClientId)
                continue;
            if (c.state !== ClientState.Playing)
                continue;
            if (c.character?.mapId !== this.id)
                continue;
            if (c.character.x === x && c.character.y === y)
                return true;
        }
        return false;
    }
    /**
     * Check if a position is occupied by an NPC.
     */
    isOccupiedByNpc(x, y) {
        return this.npcs.some(n => n.alive && n.x === x && n.y === y);
    }
    /**
     * Full walkability check: tile + players + NPCs.
     */
    canWalk(x, y, clientId, clients) {
        return this.isWalkable(x, y)
            && !this.isOccupiedByPlayer(x, y, clientId, clients)
            && !this.isOccupiedByNpc(x, y);
    }
    /**
     * Check if the tile is a chair.
     */
    isChair(x, y) {
        const spec = this.getTileSpec(x, y);
        return spec !== undefined && CHAIR_TILES.has(spec);
    }
    /**
     * Check if tile has spikes.
     */
    isSpike(x, y) {
        const spec = this.getTileSpec(x, y);
        if (spec === MapTileSpec.Spikes || spec === MapTileSpec.HiddenSpikes || spec === MapTileSpec.TimedSpikes) {
            return spec;
        }
        return false;
    }
    // ─── Warps ─────────────────────────────────────────────────────────────────
    buildWarpGrid() {
        for (const row of this.emf.warpRows) {
            for (const tile of row.tiles) {
                const w = tile.warp;
                this.warps.set(`${tile.x},${row.y}`, {
                    x: tile.x,
                    y: row.y,
                    destMap: w.destinationMap,
                    destX: w.destinationCoords.x,
                    destY: w.destinationCoords.y,
                    levelRequired: w.levelRequired,
                    door: w.door,
                });
            }
        }
    }
    /**
     * Get warp at position, or undefined if no warp.
     */
    getWarp(x, y) {
        return this.warps.get(`${x},${y}`);
    }
    // ─── NPCs ──────────────────────────────────────────────────────────────────
    spawnNpcs() {
        let index = 0;
        for (const npc of this.emf.npcs) {
            for (let i = 0; i < npc.amount; i++) {
                this.npcs.push({
                    index: index++,
                    id: npc.id,
                    x: npc.coords.x,
                    y: npc.coords.y,
                    direction: 0,
                    hp: 0, // will be set from ENF data
                    maxHp: 0,
                    alive: true,
                    spawnX: npc.coords.x,
                    spawnY: npc.coords.y,
                    spawnType: npc.spawnType,
                    respawnTime: npc.spawnTime,
                    respawnCounter: 0,
                    lastAct: 0,
                });
            }
        }
    }
    // ─── Ground Items ──────────────────────────────────────────────────────────
    addGroundItem(itemId, amount, x, y, droppedBy) {
        const uid = this.nextItemUid++;
        this.groundItems.push({
            uid, itemId, amount, x, y,
            droppedBy,
            droppedAt: Date.now(),
            protected: droppedBy !== undefined,
        });
        return uid;
    }
    removeGroundItem(uid) {
        const idx = this.groundItems.findIndex(i => i.uid === uid);
        if (idx === -1)
            return undefined;
        return this.groundItems.splice(idx, 1)[0];
    }
    getGroundItemAt(x, y) {
        return this.groundItems.find(i => i.x === x && i.y === y);
    }
    getGroundItemByUid(uid) {
        return this.groundItems.find(i => i.uid === uid);
    }
    // ─── Chests ────────────────────────────────────────────────────────────────
    /** In-memory chest items keyed by "x,y" */
    chests = new Map();
    /**
     * Check if a tile is a chest tile (MapTileSpec.Chest).
     */
    isChestTile(x, y) {
        return this.getTileSpec(x, y) === MapTileSpec.Chest;
    }
    /**
     * Get chest items at a position. Returns the array of items, or empty array.
     */
    getChestAt(x, y) {
        const key = `${x},${y}`;
        if (!this.chests.has(key))
            this.chests.set(key, []);
        return this.chests.get(key);
    }
    /**
     * Add an item to a chest at the given position.
     */
    addChestItem(x, y, itemId, amount) {
        const items = this.getChestAt(x, y);
        const existing = items.find(i => i.itemId === itemId);
        if (existing) {
            existing.amount += amount;
        }
        else {
            items.push({ itemId, amount });
        }
    }
    /**
     * Take an item from a chest at the given position.
     */
    takeChestItem(x, y, itemId) {
        const items = this.getChestAt(x, y);
        const idx = items.findIndex(i => i.itemId === itemId);
        if (idx === -1)
            return undefined;
        return items.splice(idx, 1)[0];
    }
}
/**
 * Manages all loaded maps in the game world.
 */
export class MapManager {
    maps = new Map();
    gameData;
    constructor(gameData) {
        this.gameData = gameData;
    }
    /**
     * Get or load a map by ID.
     */
    get(mapId) {
        if (this.maps.has(mapId)) {
            return this.maps.get(mapId);
        }
        const emf = this.gameData.loadMap(mapId);
        if (!emf)
            return null;
        const instance = new MapInstance(mapId, emf);
        // Initialize NPC HP from ENF data
        for (const npc of instance.npcs) {
            const enfData = this.gameData.getNpc(npc.id);
            if (enfData) {
                npc.hp = enfData.hp || 10;
                npc.maxHp = enfData.hp || 10;
            }
            else {
                npc.hp = 10;
                npc.maxHp = 10;
            }
        }
        this.maps.set(mapId, instance);
        return instance;
    }
    /**
     * Preload a range of maps.
     */
    preload(start, end) {
        let count = 0;
        for (let i = start; i <= end; i++) {
            if (this.get(i))
                count++;
        }
        return count;
    }
    /**
     * Get all currently loaded maps.
     */
    getLoadedMaps() {
        return [...this.maps.values()];
    }
}
