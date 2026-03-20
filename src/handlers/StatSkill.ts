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
 * StatSkill_Open — Player talks to a skill master NPC.
 *
 * Reference: EOEngine/src/handlers/StatSkill.cpp
 */
function StatSkill_Open(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const npcIndex = reader.getShort();

    // TODO: Look up NPC, send skill list
    Logger.dim('WORLD', `${client.character.name} opened skill master`);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.StatSkill);
    writer.addShort(npcIndex);
    writer.addString('Skill Master');
    writer.addByte(255);
    // Empty skill list
    writer.addByte(255);
    client.send(writer);
}

/**
 * StatSkill_Add — Player spends stat points.
 */
function StatSkill_Add(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const actionType = reader.getChar(); // 1=str, 2=int, 3=wis, 4=agi, 5=con, 6=cha
    const char = client.character;

    if (char.statpoints <= 0) return;

    switch (actionType) {
        case 1: char.str++; break;
        case 2: char.intl++; break;
        case 3: char.wis++; break;
        case 4: char.agi++; break;
        case 5: char.con++; break;
        case 6: char.cha++; break;
        default: return;
    }
    char.statpoints--;

    // Save to DB
    client.server.db.saveCharacter({
        ...getCharacterRowFromState(char),
    });

    // Send stat update
    const writer = new EoWriter();
    writer.addByte(PacketAction.Player);
    writer.addByte(PacketFamily.StatSkill);
    writer.addShort(char.statpoints);
    writer.addShort(char.str);
    writer.addShort(char.intl);
    writer.addShort(char.wis);
    writer.addShort(char.agi);
    writer.addShort(char.con);
    writer.addShort(char.cha);
    writer.addShort(char.maxHp);
    writer.addShort(char.maxTp);
    writer.addShort(0); // max sp
    writer.addShort(char.maxWeight);
    writer.addShort(char.mindam);
    writer.addShort(char.maxdam);
    writer.addShort(char.accuracy);
    writer.addShort(char.evade);
    writer.addShort(char.armor);
    client.send(writer);

    Logger.dim('WORLD', `${char.name} allocated stat point`);
}

/**
 * StatSkill_Take — Player learns a spell from skill master.
 */
function StatSkill_Take(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const npcIndex = reader.getShort();
    const spellId = reader.getShort();

    const char = client.character;
    if (char.skillpoints <= 0) return;

    const spellData = client.server.gameData.getSpell(spellId);
    if (!spellData) return;

    // Check if already known
    if (char.spells.find((s: any) => s.spell_id === spellId)) return;

    // Learn spell
    char.spells.push({ spell_id: spellId, level: 1 });
    char.skillpoints--;
    client.server.db.setSpell(char.id, spellId, 1);

    // Send acknowledgment
    const writer = new EoWriter();
    writer.addByte(PacketAction.Take);
    writer.addByte(PacketFamily.StatSkill);
    writer.addShort(char.skillpoints);
    writer.addShort(spellId);
    writer.addShort(0); // spell level in gold
    client.send(writer);

    Logger.log('SPELL', `${char.name} learned spell ${spellId}`);
}

/**
 * StatSkill_Remove — Player forgets a spell.
 */
function StatSkill_Remove(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const npcIndex = reader.getShort();
    const spellId = reader.getShort();

    const char = client.character;
    const spellIdx = char.spells.findIndex((s: any) => s.spell_id === spellId);
    if (spellIdx === -1) return;

    char.spells.splice(spellIdx, 1);
    client.server.db.setSpell(char.id, spellId, 0);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Remove);
    writer.addByte(PacketFamily.StatSkill);
    writer.addShort(spellId);
    client.send(writer);

    Logger.log('SPELL', `${char.name} forgot spell ${spellId}`);
}

/**
 * Helper to build a minimal CharacterRow from in-memory state.
 */
function getCharacterRowFromState(char: any) {
    return {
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
    };
}
/**
 * StatSkill_Junk — Reset character's stats and skills.
 *
 * etheos: PACKET_STATSKILL, PACKET_JUNK
 * Must be talking to a skill master NPC (ENF::Skills).
 * Calls character->Reset() which refunds all stat/skill points.
 * Reply: STATSKILL:JUNK — 18 shorts of full stat data.
 */
function StatSkill_Junk(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const char = client.character;
    // TODO: validate npc_type == ENF::Skills

    // Calculate total allocated stat points
    const baseStr = 0, baseIntl = 0, baseWis = 0, baseAgi = 0, baseCon = 0, baseCha = 0;
    const allocatedStats = (char.str - baseStr) + (char.intl - baseIntl) + (char.wis - baseWis)
        + (char.agi - baseAgi) + (char.con - baseCon) + (char.cha - baseCha);

    // Calculate total allocated skill points
    let allocatedSkills = 0;
    for (const spell of char.spells) {
        allocatedSkills += (spell.level || 1) - 1; // Each level above 1 costs a skill point
    }

    // Reset stats to base
    char.str = baseStr;
    char.intl = baseIntl;
    char.wis = baseWis;
    char.agi = baseAgi;
    char.con = baseCon;
    char.cha = baseCha;

    // Refund points
    char.statpoints += allocatedStats;
    char.skillpoints += allocatedSkills;

    // Reset spell levels to 0 (remove all learned spells)
    char.spells = [];

    // Save to DB
    client.server.db.saveCharacter({
        ...getCharacterRowFromState(char),
    });

    // Send full stat update
    const writer = new EoWriter();
    writer.addByte(PacketAction.Junk);
    writer.addByte(PacketFamily.StatSkill);
    writer.addShort(char.statpoints);
    writer.addShort(char.skillpoints);
    writer.addShort(char.hp);
    writer.addShort(char.maxHp);
    writer.addShort(char.tp);
    writer.addShort(char.maxTp);
    writer.addShort(0); // max sp
    writer.addShort(char.str);
    writer.addShort(char.intl);
    writer.addShort(char.wis);
    writer.addShort(char.agi);
    writer.addShort(char.con);
    writer.addShort(char.cha);
    writer.addShort(char.mindam || 0);
    writer.addShort(char.maxdam || 0);
    writer.addShort(char.accuracy || 0);
    writer.addShort(char.evade || 0);
    writer.addShort(char.armor || 0);
    client.send(writer);

    Logger.log('WORLD', `${char.name} reset stats and skills`);
}

// Register handlers
PacketHandler.instance.register(PacketFamily.StatSkill, PacketAction.Open, StatSkill_Open, 'playing', 0);
PacketHandler.instance.register(PacketFamily.StatSkill, PacketAction.Add, StatSkill_Add, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.StatSkill, PacketAction.Take, StatSkill_Take, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.StatSkill, PacketAction.Remove, StatSkill_Remove, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.StatSkill, PacketAction.Junk, StatSkill_Junk, 'playing', 0.5);
