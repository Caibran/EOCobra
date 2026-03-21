import { Logger } from '../utils/Logger.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PacketFamily, PacketAction, EoWriter, WelcomeRequestClientPacket, WelcomeMsgClientPacket, WelcomeAgreeClientPacket, FileType, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';

const WELCOME_GRANTED = 1;
const WELCOME_COMPLETED = 2;
const WELCOME_ERROR = 3;

const INIT_FILE_MAP = 4;
const INIT_FILE_EIF = 5;
const INIT_FILE_ENF = 6;
const INIT_FILE_ESF = 7;
const INIT_FILE_ECF = 11;

function readPubRid(filePath) {
    try {
        const fd = fs.openSync(filePath, 'r');
        const buf = Buffer.alloc(7);
        fs.readSync(fd, buf, 0, 7, 0);
        fs.closeSync(fd);
        return [buf[3], buf[4], buf[5], buf[6]];
    } catch { return [0, 0, 0, 0]; }
}

function readPubLen(filePath) {
    try {
        const fd = fs.openSync(filePath, 'r');
        const buf = Buffer.alloc(9);
        fs.readSync(fd, buf, 0, 9, 0);
        fs.closeSync(fd);
        return [buf[7], buf[8]];
    } catch { return [0, 0]; }
}

function readMapInfo(filePath) {
    try {
        const stat = fs.statSync(filePath);
        const fd = fs.openSync(filePath, 'r');
        const buf = Buffer.alloc(4);
        fs.readSync(fd, buf, 0, 4, 3);
        fs.closeSync(fd);
        return { rid: [buf[0], buf[1], buf[2], buf[3]], filesize: stat.size };
    } catch { return { rid: [0, 0, 0, 0], filesize: 0 }; }
}

function mapFilePath(config, mapId) {
    const dir = config.data.mapsDir;
    const padded = String(mapId).padStart(5, '0');
    return path.resolve(dir, `${padded}.emf`);
}

function pubFilePaths(config) {
    const dir = config.data.pubDir;
    return {
        eif: path.resolve(dir, 'dat001.eif'),
        enf: path.resolve(dir, 'dtn001.enf'),
        esf: path.resolve(dir, 'dsl001.esf'),
        ecf: path.resolve(dir, 'dat001.ecf'),
    };
}

function buildCharacterState(client, char) {
    const db = client.server.db;
    const inventory = db.getInventory(char.id);
    const spells = db.getSpells(char.id);
    const paperdoll = db.getPaperdoll(char.id);
    return {
        id: char.id, name: char.name, level: char.level, exp: char.exp,
        gender: char.gender, hairstyle: char.hairstyle, haircolor: char.haircolor,
        race: char.race, admin: char.admin, clas: char.class_id,
        mapId: char.map_id, x: char.x, y: char.y, direction: char.direction,
        hp: char.hp, maxHp: char.max_hp, tp: char.tp, maxTp: char.max_tp, maxSp: 0,
        usage: char.usage,
        str: char.str, intl: char.intl, wis: char.wis,
        agi: char.agi, con: char.con, cha: char.cha,
        statpoints: char.statpoints, skillpoints: char.skillpoints, karma: char.karma,
        mindam: 1, maxdam: 2, accuracy: 0, evade: 0, armor: 0,
        sitting: char.sitting, hidden: char.hidden !== 0,
        title: char.title, partner: char.partner,
        guildName: char.guild_name, guildRank: char.guild_rank,
        guildTag: char.guild_tag, guildRankNum: char.guild_rank_num,
        weight: 0, maxWeight: 70, paperdoll, inventory, spells,
        lastTimestamp: 0, warpAnim: -1,
    };
}

function Welcome_Request(client, reader) {
    const packet = WelcomeRequestClientPacket.deserialize(reader);
    const characterId = packet.characterId;

    if (!client.player?.accountId) { client.close(); return; }

    const db = client.server.db;
    const charRow = db.getCharacter(characterId);
    if (!charRow || charRow.account_id !== client.player.accountId) { client.close(); return; }

    const char = buildCharacterState(client, charRow);
    client.character = char;

    const config = client.server.config;
    const pubs = pubFilePaths(config);
    const mapInfo = readMapInfo(mapFilePath(config, char.mapId));
    const eifRid = readPubRid(pubs.eif); const eifLen = readPubLen(pubs.eif);
    const enfRid = readPubRid(pubs.enf); const enfLen = readPubLen(pubs.enf);
    const esfRid = readPubRid(pubs.esf); const esfLen = readPubLen(pubs.esf);
    const ecfRid = readPubRid(pubs.ecf); const ecfLen = readPubLen(pubs.ecf);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Welcome);
    writer.addShort(WELCOME_GRANTED);
    writer.addShort(client.id);
    writer.addInt(char.id);
    writer.addShort(char.mapId);
    for (const b of mapInfo.rid) writer.addByte(b);
    writer.addThree(mapInfo.filesize);
    for (const b of eifRid) writer.addByte(b);
    for (const b of eifLen) writer.addByte(b);
    for (const b of enfRid) writer.addByte(b);
    for (const b of enfLen) writer.addByte(b);
    for (const b of esfRid) writer.addByte(b);
    for (const b of esfLen) writer.addByte(b);
    for (const b of ecfRid) writer.addByte(b);
    for (const b of ecfLen) writer.addByte(b);
    writer.addString(char.name); writer.addByte(255);
    writer.addString(char.title || ''); writer.addByte(255);
    writer.addString(char.guildName || ''); writer.addByte(255);
    writer.addString(char.guildRank || ''); writer.addByte(255);
    writer.addChar(char.clas);
    writer.addString(char.guildTag || '');
    writer.addChar(char.admin);
    writer.addChar(char.level); writer.addInt(char.exp); writer.addInt(char.usage);
    writer.addShort(char.hp); writer.addShort(char.maxHp);
    writer.addShort(char.tp); writer.addShort(char.maxTp);
    writer.addShort(char.maxSp);
    writer.addShort(char.statpoints); writer.addShort(char.skillpoints);
    writer.addShort(char.karma);
    writer.addShort(char.mindam); writer.addShort(char.maxdam);
    writer.addShort(char.accuracy); writer.addShort(char.evade); writer.addShort(char.armor);
    writer.addShort(char.str); writer.addShort(char.intl); writer.addShort(char.wis);
    writer.addShort(char.agi); writer.addShort(char.con); writer.addShort(char.cha);
    for (const item of char.paperdoll) writer.addShort(item);
    writer.addChar(char.guildRankNum);
    writer.addShort(config.character.jailMap || 0);
    writer.addShort(4); writer.addChar(24); writer.addChar(24);
    writer.addShort(0); writer.addShort(0); writer.addShort(0);
    writer.addShort(2);
    writer.addChar((char.usage === 0) ? 2 : 0);
    writer.addByte(255);
    client.send(writer);
    Logger.dim('WORLD', `${char.name} selected (map ${char.mapId})`);
}

function Welcome_Msg(client, reader) {
    const packet = WelcomeMsgClientPacket.deserialize(reader);

    if (!client.character) { client.close(); return; }

    const char = client.character;
    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Welcome);
    writer.addShort(WELCOME_COMPLETED);
    writer.addByte(255);
    const news = ['Welcome to EOCobra!', 'A JavaScript EO server emulator.', 'Built with eolib.', 'Persistent SQLite database.', '', '', '', '', ''];
    for (const line of news) { writer.addString(line || ' '); writer.addByte(255); }
    writer.addChar(char.weight); writer.addChar(char.maxWeight);
    for (const item of char.inventory) { writer.addShort(item.item_id); writer.addInt(item.amount); }
    writer.addByte(255);
    for (const spell of char.spells) { writer.addShort(spell.spell_id); writer.addShort(spell.level); }
    writer.addByte(255);

    const nearbyClients = [];
    for (const [, otherClient] of client.server.clients) {
        if (otherClient.state === ClientState.Playing && otherClient.character?.mapId === char.mapId) {
            nearbyClients.push(otherClient);
        }
    }
    nearbyClients.push(client);
    writer.addChar(nearbyClients.length); writer.addByte(255);

    for (const nc of nearbyClients) {
        const c = nc.character;
        if (!c) continue;
        writer.addString(c.name); writer.addByte(255);
        writer.addShort(nc.id); writer.addShort(c.mapId);
        writer.addShort(c.x); writer.addShort(c.y);
        writer.addChar(c.direction); writer.addChar(6);
        writer.addString(c.guildTag || '');
        writer.addChar(c.level); writer.addChar(c.gender);
        writer.addChar(c.hairstyle); writer.addChar(c.haircolor); writer.addChar(c.race);
        writer.addShort(c.maxHp); writer.addShort(c.hp);
        writer.addShort(c.maxTp); writer.addShort(c.tp);
        for (let i = 0; i < 9; i++) writer.addShort(0);
        writer.addChar(c.sitting); writer.addChar(c.hidden ? 1 : 0);
        writer.addByte(255);
    }

    const mapInst = client.server.mapManager.get(char.mapId);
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

    client.state = ClientState.Playing;
    for (const [, otherClient] of client.server.clients) {
        if (otherClient.id === client.id) continue;
        if (otherClient.state !== ClientState.Playing) continue;
        if (otherClient.character?.mapId !== char.mapId) continue;
        const arriveWriter = new EoWriter();
        arriveWriter.addByte(PacketAction.Agree);
        arriveWriter.addByte(PacketFamily.Players);
        arriveWriter.addString(char.name); arriveWriter.addByte(255);
        arriveWriter.addShort(client.id); arriveWriter.addShort(char.mapId);
        arriveWriter.addShort(char.x); arriveWriter.addShort(char.y);
        arriveWriter.addChar(char.direction); arriveWriter.addChar(6);
        arriveWriter.addString(char.guildTag || '');
        arriveWriter.addChar(char.level); arriveWriter.addChar(char.gender);
        arriveWriter.addChar(char.hairstyle); arriveWriter.addChar(char.haircolor); arriveWriter.addChar(char.race);
        arriveWriter.addShort(char.maxHp); arriveWriter.addShort(char.hp);
        arriveWriter.addShort(char.maxTp); arriveWriter.addShort(char.tp);
        for (let i = 0; i < 9; i++) arriveWriter.addShort(0);
        arriveWriter.addChar(char.sitting); arriveWriter.addChar(char.hidden ? 1 : 0);
        arriveWriter.addByte(255);
        otherClient.send(arriveWriter);
    }
    Logger.ok('WORLD', `${char.name} entered the world at (${char.x}, ${char.y}) on map ${char.mapId}`);
}

function Welcome_Agree(client, reader) {
    const packet = WelcomeAgreeClientPacket.deserialize(reader);
    const fileType = packet.fileType;

    if (packet.sessionId !== client.id) {
        client.close();
        return;
    }

    let fileId = 0;
    if (packet.fileTypeData) {
        fileId = packet.fileTypeData.fileId || 0;
    }

    const config = client.server.config;
    const pubs = pubFilePaths(config);
    let filePath;
    let initReplyCode;
    let isMap = false;

    switch (fileType) {
        case FileType.Emf:
            filePath = mapFilePath(config, fileId);
            initReplyCode = INIT_FILE_MAP;
            isMap = true;
            break;
        case FileType.Eif:
            filePath = pubs.eif;
            initReplyCode = INIT_FILE_EIF;
            break;
        case FileType.Enf:
            filePath = pubs.enf;
            initReplyCode = INIT_FILE_ENF;
            break;
        case FileType.Esf:
            filePath = pubs.esf;
            initReplyCode = INIT_FILE_ESF;
            break;
        case FileType.Ecf:
            filePath = pubs.ecf;
            initReplyCode = INIT_FILE_ECF;
            break;
        default:
            Logger.warn('DATA', `Client #${client.id} requested unknown file type ${fileType}`);
            return;
    }

    let fileData;
    try {
        fileData = fs.readFileSync(filePath);
    } catch (err) {
        Logger.error('DATA', `Failed to read file: ${filePath}`);
        return;
    }

    const writer = new EoWriter();
    writer.addByte(PacketAction.Init);
    writer.addByte(PacketFamily.Init);
    writer.addChar(initReplyCode);
    if (!isMap) writer.addChar(1);
    for (let i = 0; i < fileData.length; i++) writer.addByte(fileData[i]);
    client.send(writer);

    const typeName = ['', 'MAP', 'EIF', 'ENF', 'ESF', 'ECF'][fileType] || '?';
    Logger.dim('DATA', `Sent ${typeName} file (${fileData.length} bytes) to client #${client.id}`);
}

PacketHandler.instance.register(PacketFamily.Welcome, PacketAction.Request, Welcome_Request, 'character_menu', 0);
PacketHandler.instance.register(PacketFamily.Welcome, PacketAction.Msg, Welcome_Msg, 'logging_in', 0);
PacketHandler.instance.register(PacketFamily.Welcome, PacketAction.Agree, Welcome_Agree, 'logging_in', 0.15);
