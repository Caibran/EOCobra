import { Logger } from '../utils/Logger.js';
import { PacketFamily, PacketAction, EoWriter, WarpAcceptClientPacket, WarpTakeClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';

function Warp_Accept(client, reader) {
    if (!client.character) return;

    WarpAcceptClientPacket.deserialize(reader);

    const char = client.character;
    const anim = char.warpAnim ?? -1;
    Logger.dim('WARP', `Warp_Accept for ${char.name}: warpAnim=${anim}, mapId=${char.mapId}`);
    if (anim === -1) {
        Logger.warn('WARP', `Warp_Accept REJECTED: warpAnim is INVALID (-1)`);
        return;
    }
    char.warpAnim = -1;

    const mapInst = client.server.mapManager.get(char.mapId);
    const nearbyPlayers = [client];
    for (const [, otherClient] of client.server.clients) {
        if (otherClient.id === client.id) continue;
        if (otherClient.state !== ClientState.Playing) continue;
        if (otherClient.character?.mapId !== char.mapId) continue;
        nearbyPlayers.push(otherClient);
    }

    const writer = new EoWriter();
    writer.addByte(PacketAction.Agree);
    writer.addByte(PacketFamily.Warp);
    writer.addChar(2);
    writer.addShort(char.mapId);
    writer.addChar(anim);
    writer.addChar(nearbyPlayers.length);
    writer.addByte(255);

    for (const nc of nearbyPlayers) {
        const c = nc.character;
        if (!c) continue;
        writer.addString(c.name); writer.addByte(255);
        writer.addShort(nc.id); writer.addShort(c.mapId);
        writer.addShort(c.x); writer.addShort(c.y);
        writer.addChar(c.direction); writer.addChar(6);
        writer.addString(c.guildTag);
        writer.addChar(c.level); writer.addChar(c.gender);
        writer.addChar(c.hairstyle); writer.addChar(c.haircolor); writer.addChar(c.race);
        writer.addShort(c.maxHp); writer.addShort(c.hp);
        writer.addShort(c.maxTp); writer.addShort(c.tp);
        for (let i = 0; i < 9; i++) writer.addShort(0);
        writer.addChar(c.sitting); writer.addChar(c.hidden ? 1 : 0);
        writer.addByte(255);
    }

    if (mapInst) {
        for (const npc of mapInst.npcs) {
            if (!npc.alive) continue;
            writer.addChar(npc.index); writer.addShort(npc.id);
            writer.addChar(npc.x); writer.addChar(npc.y); writer.addChar(npc.direction);
        }
    }
    writer.addByte(255);

    if (mapInst) {
        for (const item of mapInst.groundItems) {
            writer.addShort(item.uid); writer.addShort(item.itemId);
            writer.addChar(item.x); writer.addChar(item.y); writer.addThree(item.amount);
        }
    }
    client.send(writer);
    Logger.ok('WARP', `Warp_Accept sent: mapId=${char.mapId}, players=${nearbyPlayers.length}, npcs=${mapInst?.npcs.filter(n => n.alive).length || 0}`);
}

function Warp_Take(client, reader) {
    if (!client.character) return;

    WarpTakeClientPacket.deserialize(reader);

    const mapId = client.character.mapId;
    const config = client.server.config;
    const mapsDir = config.data.mapsDir;
    const padded = String(mapId).padStart(5, '0');
    const mapPath = require('node:path').resolve(mapsDir, `${padded}.emf`);

    let fileData;
    try { fileData = require('node:fs').readFileSync(mapPath); }
    catch { Logger.warn('DATA', `Warp_Take: Map file ${mapPath} not found`); return; }

    const writer = new EoWriter();
    writer.addByte(PacketAction.Init);
    writer.addByte(PacketFamily.Init);
    writer.addChar(3);
    for (let i = 0; i < fileData.length; i++) writer.addByte(fileData[i]);
    client.send(writer);
    Logger.dim('DATA', `Sent MAP file (${fileData.length} bytes) for warp to map ${mapId}`);
}

PacketHandler.instance.register(PacketFamily.Warp, PacketAction.Accept, Warp_Accept, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Warp, PacketAction.Take, Warp_Take, 'playing', 0.15);
