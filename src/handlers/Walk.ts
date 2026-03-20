import {
    PacketFamily,
    PacketAction,
    EoReader,
    EoWriter,
} from 'eolib';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

const WARP_LOCAL = 1;
const WARP_SWITCH = 2;

/**
 * Compute the target position for a step in the given direction.
 */
function targetPosition(x: number, y: number, direction: number): { tx: number; ty: number } {
    let tx = x, ty = y;
    // etheos: DIRECTION_DOWN=0, DIRECTION_LEFT=1, DIRECTION_UP=2, DIRECTION_RIGHT=3
    switch (direction) {
        case 0: ty++; break; // Down
        case 1: tx--; break; // Left
        case 2: ty--; break; // Up
        case 3: tx++; break; // Right
    }
    return { tx, ty };
}

/**
 * Execute a warp — sends WARP_LOCAL or WARP_SWITCH and announces departure/arrival.
 * Matches etheos Character::Warp().
 */
function executeWarp(client: EOClient, warp: { destMap: number; destX: number; destY: number }): void {
    const char = client.character!;
    const oldMapId = char.mapId;
    const isSameMap = (oldMapId === warp.destMap);

    char.mapId = warp.destMap;
    char.x = warp.destX;
    char.y = warp.destY;
    char.sitting = 0; // SIT_STAND
    char.warpAnim = 0; // WARP_ANIMATION_NONE — signals Warp_Accept that a warp is pending

    // Make sure destination map is loaded
    client.server.mapManager.get(warp.destMap);

    // Send warp request to client (etheos format)
    const warpWriter = new EoWriter();
    warpWriter.addByte(PacketAction.Request);
    warpWriter.addByte(PacketFamily.Warp);

    if (isSameMap) {
        warpWriter.addChar(WARP_LOCAL);
        warpWriter.addShort(warp.destMap);
        warpWriter.addChar(warp.destX);
        warpWriter.addChar(warp.destY);
    } else {
        warpWriter.addChar(WARP_SWITCH);
        warpWriter.addShort(warp.destMap);

        // Map RID (4 raw bytes) + filesize (3-byte EO)
        const config = client.server.config;
        const dir = config.data.mapsDir;
        const padded = String(warp.destMap).padStart(5, '0');
        const mapPath = path.resolve(dir, `${padded}.emf`);
        try {
            const stat = fs.statSync(mapPath);
            const fd = fs.openSync(mapPath, 'r');
            const ridBuf = Buffer.alloc(4);
            fs.readSync(fd, ridBuf, 0, 4, 3); // RID at offset 3
            fs.closeSync(fd);
            for (const b of ridBuf) warpWriter.addByte(b);
            warpWriter.addThree(stat.size);
        } catch {
            warpWriter.addByte(0); warpWriter.addByte(0);
            warpWriter.addByte(0); warpWriter.addByte(0);
            warpWriter.addThree(0);
        }
        warpWriter.addChar(0); // ?
        warpWriter.addChar(0); // ?
    }
    client.send(warpWriter);

    // Announce departure from old map
    for (const [, otherClient] of client.server.clients) {
        if (otherClient.id === client.id) continue;
        if (otherClient.state !== ClientState.Playing) continue;
        if (otherClient.character?.mapId !== oldMapId) continue;

        const leaveWriter = new EoWriter();
        leaveWriter.addByte(PacketAction.Remove);
        leaveWriter.addByte(PacketFamily.Avatar);
        leaveWriter.addShort(client.id);
        otherClient.send(leaveWriter);
    }

    // Announce arrival on new map (only if cross-map warp)
    if (!isSameMap) {
        for (const [, otherClient] of client.server.clients) {
            if (otherClient.id === client.id) continue;
            if (otherClient.state !== ClientState.Playing) continue;
            if (otherClient.character?.mapId !== warp.destMap) continue;

            const arriveWriter = new EoWriter();
            arriveWriter.addByte(PacketAction.Agree);
            arriveWriter.addByte(PacketFamily.Players);
            arriveWriter.addString(char.name);
            arriveWriter.addByte(255);
            arriveWriter.addShort(client.id);
            arriveWriter.addShort(char.mapId);
            arriveWriter.addShort(char.x);
            arriveWriter.addShort(char.y);
            arriveWriter.addChar(char.direction);
            arriveWriter.addChar(6);
            arriveWriter.addString(char.guildTag);
            arriveWriter.addChar(char.level);
            arriveWriter.addChar(char.gender);
            arriveWriter.addChar(char.hairstyle);
            arriveWriter.addChar(char.haircolor);
            arriveWriter.addChar(char.race);
            arriveWriter.addShort(char.maxHp);
            arriveWriter.addShort(char.hp);
            arriveWriter.addShort(char.maxTp);
            arriveWriter.addShort(char.tp);
            for (let i = 0; i < 9; i++) arriveWriter.addShort(0);
            arriveWriter.addChar(char.sitting);
            arriveWriter.addChar(char.hidden ? 1 : 0);
            arriveWriter.addByte(255);
            otherClient.send(arriveWriter);
        }
    }
}

/**
 * Walk_Player — Normal player walking with full collision checking and warp triggers.
 *
 * Reference: EOEngine/src/handlers/Walk.cpp
 */
function Walk_Player(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const direction = reader.getChar();
    const timestamp = reader.getThree();
    const x = reader.getChar();
    const y = reader.getChar();

    const char = client.character;

    // Enforce timestamps
    if (client.server.config.timestamps.enforceTimestamps) {
        if (char.lastTimestamp && timestamp - char.lastTimestamp < 36) {
            return;
        }
    }
    char.lastTimestamp = timestamp;

    // Can't walk while sitting
    if (char.sitting !== 0) return;

    // Direction validation
    if (direction > 3) return;

    // Compute target tile
    const { tx, ty } = targetPosition(char.x, char.y, direction);

    // Load map instance
    const mapInst = client.server.mapManager.get(char.mapId);

    // ── Bounds check (etheos: InBounds) ──
    if (tx < 0 || ty < 0 || (mapInst && (tx >= mapInst.width || ty >= mapInst.height))) {
        return;
    }

    // ── Warp check FIRST (etheos: Map::Walk checks warp BEFORE collision) ──
    if (mapInst) {
        const warp = mapInst.getWarp(tx, ty);
        if (warp) {
            // Level requirement
            if (char.level < warp.levelRequired) {
                return; // WalkFail
            }
            // Door check (must be open or no door)
            if (warp.door > 0) {
                // TODO: door open state tracking
            }

            // Execute warp — etheos calls from->Warp(warp.map, warp.x, warp.y)
            executeWarp(client, warp);
            return; // WalkWarped — don't broadcast normal walk
        }

        // ── Normal collision check ──
        if (!mapInst.canWalk(tx, ty, client.id, client.server.clients)) {
            return;
        }

        // Check for spike tiles
        const spike = mapInst.isSpike(tx, ty);
        if (spike) {
            const damage = Math.max(1, Math.floor(char.maxHp * 0.1));
            char.hp = Math.max(0, char.hp - damage);

            const hpWriter = new EoWriter();
            hpWriter.addByte(PacketAction.Player);
            hpWriter.addByte(PacketFamily.Effect);
            hpWriter.addShort(damage);
            hpWriter.addShort(char.hp);
            hpWriter.addShort(char.maxHp);
            client.send(hpWriter);

            if (char.hp <= 0) {
                return;
            }
        }
    }

    // Update position
    char.x = tx;
    char.y = ty;
    char.direction = direction;

    // Broadcast walk to nearby players
    for (const [, otherClient] of client.server.clients) {
        if (otherClient.id === client.id) continue;
        if (otherClient.state !== ClientState.Playing) continue;
        if (otherClient.character?.mapId !== char.mapId) continue;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Player);
        writer.addByte(PacketFamily.Walk);
        writer.addShort(client.id);
        writer.addChar(direction);
        writer.addChar(char.x);
        writer.addChar(char.y);
        otherClient.send(writer);
    }
}

/**
 * Walk_Admin — Admin walking (bypasses collision).
 */
function Walk_Admin(client: EOClient, reader: EoReader): void {
    if (!client.character) return;
    if (client.character.admin < 2) {
        Walk_Player(client, reader);
        return;
    }

    const direction = reader.getChar();
    const timestamp = reader.getThree();
    const x = reader.getChar();
    const y = reader.getChar();

    const char = client.character;
    if (direction > 3) return;

    const { tx, ty } = targetPosition(char.x, char.y, direction);
    char.x = tx;
    char.y = ty;
    char.direction = direction;

    // Broadcast to nearby
    for (const [, otherClient] of client.server.clients) {
        if (otherClient.id === client.id) continue;
        if (otherClient.state !== ClientState.Playing) continue;
        if (otherClient.character?.mapId !== char.mapId) continue;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Player);
        writer.addByte(PacketFamily.Walk);
        writer.addShort(client.id);
        writer.addChar(direction);
        writer.addChar(char.x);
        writer.addChar(char.y);
        otherClient.send(writer);
    }
}

// Register handlers
PacketHandler.instance.register(PacketFamily.Walk, PacketAction.Player, Walk_Player, 'playing', 0.4);
PacketHandler.instance.register(PacketFamily.Walk, PacketAction.Admin, Walk_Admin, 'playing', 0.4);
PacketHandler.instance.register(PacketFamily.Walk, PacketAction.Spec, Walk_Admin, 'playing', 0.4);
