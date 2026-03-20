import { Logger } from '../utils/Logger.js';
import {
    PacketFamily,
    PacketAction,
    EoReader,
    EoWriter,
} from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

/**
 * Warp_Accept — Player accepts a warp request from the server.
 * Server sends nearby entity data for the new map.
 *
 * Reference: EOEngine/src/handlers/Warp.cpp
 */
function Warp_Accept(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const char = client.character;

    // etheos anti-cheat: warp_anim must be set by executeWarp
    const anim = char.warpAnim ?? -1;
    Logger.dim('WARP', `Warp_Accept for ${char.name}: warpAnim=${anim}, mapId=${char.mapId}`);
    if (anim === -1) {
        Logger.warn('WARP', `Warp_Accept REJECTED: warpAnim is INVALID (-1)`);
        return; // No pending warp — ignore
    }
    char.warpAnim = -1; // Consume — reset to INVALID

    const mapInst = client.server.mapManager.get(char.mapId);

    // Gather nearby players on this map — etheos includes self
    // (Map::Enter adds character to map->characters BEFORE Warp_Accept)
    const nearbyPlayers: EOClient[] = [client]; // self first
    for (const [, otherClient] of client.server.clients) {
        if (otherClient.id === client.id) continue;
        if (otherClient.state !== ClientState.Playing) continue;
        if (otherClient.character?.mapId !== char.mapId) continue;
        nearbyPlayers.push(otherClient);
    }

    // Build Warp:Agree response — matches etheos Warp_Accept format
    const writer = new EoWriter();
    writer.addByte(PacketAction.Agree);
    writer.addByte(PacketFamily.Warp);

    writer.addChar(2);              // warp type constant (etheos: AddChar(2))
    writer.addShort(char.mapId);    // current map id
    writer.addChar(anim);              // warp animation from pending warp
    writer.addChar(nearbyPlayers.length);
    writer.addByte(255);

    // Nearby characters
    for (const nc of nearbyPlayers) {
        const c = nc.character;
        if (!c) continue;
        writer.addString(c.name);
        writer.addByte(255);
        writer.addShort(nc.id);
        writer.addShort(c.mapId);
        writer.addShort(c.x);
        writer.addShort(c.y);
        writer.addChar(c.direction);
        writer.addChar(6);
        writer.addString(c.guildTag);
        writer.addChar(c.level);
        writer.addChar(c.gender);
        writer.addChar(c.hairstyle);
        writer.addChar(c.haircolor);
        writer.addChar(c.race);
        writer.addShort(c.maxHp);
        writer.addShort(c.hp);
        writer.addShort(c.maxTp);
        writer.addShort(c.tp);
        // Equipment (9 slots — boots, gloves, accessory, armor, belt, shield, hat, weapon, ring)
        for (let i = 0; i < 9; i++) writer.addShort(0);
        writer.addChar(c.sitting);
        writer.addChar(c.hidden ? 1 : 0);
        writer.addByte(255);
    }

    // Nearby NPCs
    if (mapInst) {
        for (const npc of mapInst.npcs) {
            if (!npc.alive) continue;
            writer.addChar(npc.index);
            writer.addShort(npc.id);
            writer.addChar(npc.x);
            writer.addChar(npc.y);
            writer.addChar(npc.direction);
        }
    }
    writer.addByte(255);

    // Ground items
    if (mapInst) {
        for (const item of mapInst.groundItems) {
            writer.addShort(item.uid);
            writer.addShort(item.itemId);
            writer.addChar(item.x);
            writer.addChar(item.y);
            writer.addThree(item.amount);
        }
    }

    client.send(writer);
    Logger.ok('WARP', `Warp_Accept sent: mapId=${char.mapId}, players=${nearbyPlayers.length}, npcs=${mapInst?.npcs.filter(n => n.alive).length || 0}`);
}

/**
 * Warp_Take — Client requests a map file for the warp destination.
 * etheos: calls client->Upload(FILE_MAP, mapid, INIT_BANNED)
 * Note: etheos uses INIT_BANNED (3) as the reply code here, not INIT_FILE_MAP.
 */
function Warp_Take(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const mapId = client.character.mapId; // Use character's current map (already warped)

    // Read the EMF file from disk (same approach as Welcome_Agree)
    const config = client.server.config;
    const mapsDir = config.data.mapsDir;
    const padded = String(mapId).padStart(5, '0');
    const mapPath = require('node:path').resolve(mapsDir, `${padded}.emf`);

    let fileData: Buffer;
    try {
        fileData = require('node:fs').readFileSync(mapPath);
    } catch {
        Logger.warn('DATA', `Warp_Take: Map file ${mapPath} not found`);
        return;
    }

    // Build Init reply packet — matches etheos Upload(FILE_MAP, ..., INIT_BANNED)
    const writer = new EoWriter();
    writer.addByte(PacketAction.Init);  // 255
    writer.addByte(PacketFamily.Init);  // 255
    writer.addChar(3);                  // INIT_BANNED = 3 (etheos uses this for Warp_Take)

    // Append raw file data
    for (let i = 0; i < fileData.length; i++) {
        writer.addByte(fileData[i]);
    }

    client.send(writer);
    Logger.dim('DATA', `Sent MAP file (${fileData.length} bytes) for warp to map ${mapId}`);
}

// Register handlers
PacketHandler.instance.register(PacketFamily.Warp, PacketAction.Accept, Warp_Accept, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Warp, PacketAction.Take, Warp_Take, 'playing', 0.15);
