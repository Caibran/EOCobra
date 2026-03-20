import { Logger } from '../utils/Logger.js';
import {
    PacketFamily,
    PacketAction,
    EoReader,
    EoWriter,
} from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

// Guild reply codes (from etheos)
const GUILD_CREATE_BEGIN = 1;
const GUILD_CREATE_ADD = 2;
const GUILD_CREATE_ADD_CONFIRM = 3;
const GUILD_EXISTS = 4;
const GUILD_NOT_APPROVED = 5;
const GUILD_JOIN_REQUEST = 6;
const GUILD_NOT_RECRUITER = 7;
const GUILD_RECRUITER_WRONG_GUILD = 8;
const GUILD_RECRUITER_NOT_HERE = 9;
const GUILD_RECRUITER_OFFLINE = 10;
const GUILD_UPDATED = 11;
const GUILD_REMOVED = 12;
const GUILD_REMOVE_LEADER = 13;
const GUILD_REMOVE_NOT_MEMBER = 14;
const GUILD_RANKING_LEADER = 15;
const GUILD_RANKING_NOT_MEMBER = 16;

// Guild info types (from etheos)
const GUILD_INFO_DESCRIPTION = 1;
const GUILD_INFO_RANKS = 2;
const GUILD_INFO_BANK = 3;

/**
 * Guild_Request — Begin guild creation process.
 * etheos: reader.GetInt()=session, reader.GetByte()=255,
 *   reader.GetBreakString()=tag, reader.GetBreakString()=name
 */
function Guild_Request(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const _session = reader.getInt();
    reader.getByte();
    const tag = reader.getString().toUpperCase();
    const name = reader.getString();

    const char = client.character;

    // Must already be at a guild NPC (checked by client)
    if ((char as any).guildTag && (char as any).guildTag.trim() !== '') {
        return; // Already in a guild
    }

    // Validate tag (3 chars) and name
    if (tag.length < 2 || tag.length > 3 || name.length < 4 || name.length > 24) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply);
        reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_NOT_APPROVED);
        client.send(reply);
        return;
    }

    // Check if guild tag or name already exists
    const existingGuild = client.server.db.getGuild(tag);
    if (existingGuild) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply);
        reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_EXISTS);
        client.send(reply);
        return;
    }

    // Check gold
    const guildPrice = client.server.config.limits?.guildPrice || 50000;
    const gold = char.inventory.find((i: any) => i.item_id === 1);
    if (!gold || gold.amount < guildPrice) return;

    // Store pending creation on client
    (client as any).guildCreateTag = tag;
    (client as any).guildCreateName = name;

    // Send creation begin to creator
    const reply = new EoWriter();
    reply.addByte(PacketAction.Reply);
    reply.addByte(PacketFamily.Guild);
    reply.addChar(GUILD_CREATE_BEGIN);
    client.send(reply);

    // For simplicity (no member requirement), complete creation immediately
    completeGuildCreation(client, tag, name);
}

/**
 * Complete guild creation — create in DB, assign to player.
 */
function completeGuildCreation(client: EOClient, tag: string, name: string): void {
    const char = client.character;
    if (!char) return;

    const guildPrice = client.server.config.limits?.guildPrice || 50000;

    // Deduct gold
    const gold = char.inventory.find((i: any) => i.item_id === 1);
    if (gold) {
        gold.amount -= guildPrice;
        if (gold.amount <= 0) {
            char.inventory = char.inventory.filter((i: any) => i.item_id !== 1);
        }
        client.server.db.setInventoryItem(char.id, 1, gold.amount || 0);
    }

    // Create guild in DB
    client.server.db.createGuild(tag, name, char.name);

    // Assign to character
    char.guildTag = tag;
    char.guildName = name;
    char.guildRank = 'Founder';
    char.guildRankNum = 0;

    // Save to DB
    client.server.db.updateCharacterGuild(char.id, tag, name, 'Founder', 0);

    // Send confirmation
    const reply = new EoWriter();
    reply.addByte(PacketAction.Create);
    reply.addByte(PacketFamily.Guild);
    reply.addShort(client.id);
    reply.addByte(255);
    reply.addString(tag);
    reply.addByte(255);
    reply.addString(name);
    reply.addByte(255);
    reply.addString('Founder');
    reply.addByte(255);
    reply.addInt(gold?.amount || 0);
    client.send(reply);

    Logger.ok('GUILD', `${char.name} created guild: ${name} [${tag}]`);
}

/**
 * Guild_Accept — Accept guild creation invite.
 */
function Guild_Accept(client: EOClient, _reader: EoReader): void {
    // In simplified mode this is a no-op (no member requirement)
}

/**
 * Guild_Remove — Leave the guild.
 * etheos: called when at a guild NPC
 */
function Guild_Remove(client: EOClient, _reader: EoReader): void {
    if (!client.character) return;
    const char = client.character;
    if (!char.guildTag || char.guildTag.trim() === '') return;

    // Remove from guild
    client.server.db.removeGuildMember(char.guildTag, char.name);

    char.guildTag = '   ';
    char.guildName = '';
    char.guildRank = '';
    char.guildRankNum = 0;

    client.server.db.updateCharacterGuild(char.id, '   ', '', '', 0);

    const reply = new EoWriter();
    reply.addByte(PacketAction.Reply);
    reply.addByte(PacketFamily.Guild);
    reply.addShort(GUILD_REMOVED);
    client.send(reply);

    Logger.log('GUILD', `${char.name} left their guild`);
}

/**
 * Guild_Agree — Update guild description or ranks.
 * etheos: reader.GetInt()=session, reader.GetShort()=info type
 */
function Guild_Agree(client: EOClient, reader: EoReader): void {
    if (!client.character) return;
    const char = client.character;
    if (!char.guildTag || char.guildRankNum > 1) return;

    const _session = reader.getInt();
    const infoType = reader.getShort();

    if (infoType === GUILD_INFO_DESCRIPTION) {
        const description = reader.getFixedString(reader.remaining);

        client.server.db.updateGuildDescription(char.guildTag, description);

        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply);
        reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_UPDATED);
        client.send(reply);
    } else if (infoType === GUILD_INFO_RANKS) {
        const ranks: string[] = [];
        for (let i = 0; i < 9; i++) {
            if (reader.remaining > 0) {
                ranks.push(reader.getString());
            }
        }

        client.server.db.updateGuildRanks(char.guildTag, ranks);

        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply);
        reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_UPDATED);
        client.send(reply);
    }
}

/**
 * Guild_Player — Request to join a guild.
 * etheos: reader.GetInt()=session, reader.GetByte()=255,
 *   reader.GetBreakString()=tag, reader.GetBreakString()=recruiter name
 */
function Guild_Player(client: EOClient, reader: EoReader): void {
    if (!client.character) return;
    const char = client.character;
    if (char.guildTag && char.guildTag.trim() !== '') return; // already in guild

    const _session = reader.getInt();
    reader.getByte();
    const tag = reader.getString().toUpperCase();
    const recruiterName = reader.getString().toLowerCase();

    // Find recruiter
    let recruiter: EOClient | undefined;
    for (const [, c] of client.server.clients) {
        if (c.character?.name.toLowerCase() === recruiterName) {
            recruiter = c;
            break;
        }
    }

    if (!recruiter || !recruiter.character) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply);
        reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_RECRUITER_OFFLINE);
        client.send(reply);
        return;
    }

    if (recruiter.character.mapId !== char.mapId) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply);
        reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_RECRUITER_NOT_HERE);
        client.send(reply);
        return;
    }

    if (!recruiter.character.guildTag || recruiter.character.guildTag !== tag) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply);
        reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_RECRUITER_WRONG_GUILD);
        client.send(reply);
        return;
    }

    if (recruiter.character.guildRankNum > 1) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply);
        reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_NOT_RECRUITER);
        client.send(reply);
        return;
    }

    // Store pending join
    (client as any).guildJoinTag = tag;

    // Send join request to recruiter
    const requestWriter = new EoWriter();
    requestWriter.addByte(PacketAction.Reply);
    requestWriter.addByte(PacketFamily.Guild);
    requestWriter.addShort(GUILD_JOIN_REQUEST);
    requestWriter.addShort(client.id);
    requestWriter.addString(char.name);
    recruiter.send(requestWriter);
}

/**
 * Guild_Use — Recruiter accepts a join request.
 * etheos: reader.GetShort() = joiner pid
 */
function Guild_Use(client: EOClient, reader: EoReader): void {
    if (!client.character) return;
    const char = client.character;
    if (!char.guildTag || char.guildRankNum > 1) return;

    const joinerId = reader.getShort();
    const joiner = client.server.clients.get(joinerId);
    if (!joiner || !joiner.character) return;
    if (joiner.character.guildTag && joiner.character.guildTag.trim() !== '') return;
    if ((joiner as any).guildJoinTag !== char.guildTag) return;

    // Add to guild
    const guild = client.server.db.getGuild(char.guildTag);
    if (!guild) return;

    joiner.character.guildTag = char.guildTag;
    joiner.character.guildName = char.guildName;
    joiner.character.guildRank = 'Member';
    joiner.character.guildRankNum = 9;

    client.server.db.updateCharacterGuild(
        joiner.character.id,
        char.guildTag, char.guildName,
        'Member', 9
    );
    client.server.db.addGuildMember(char.guildTag, joiner.character.name, 9);

    // Notify recruiter
    const reply = new EoWriter();
    reply.addByte(PacketAction.Reply);
    reply.addByte(PacketFamily.Guild);
    reply.addShort(GUILD_UPDATED);
    client.send(reply);

    // Notify joiner — send guild create to update their display
    const joinReply = new EoWriter();
    joinReply.addByte(PacketAction.Create);
    joinReply.addByte(PacketFamily.Guild);
    joinReply.addShort(joiner.id);
    joinReply.addByte(255);
    joinReply.addString(char.guildTag);
    joinReply.addByte(255);
    joinReply.addString(char.guildName);
    joinReply.addByte(255);
    joinReply.addString('Member');
    joinReply.addByte(255);
    joinReply.addInt(0);
    joiner.send(joinReply);

    (joiner as any).guildJoinTag = undefined;
    Logger.log('GUILD', `${joiner.character.name} joined guild ${char.guildName}`);
}

/**
 * Guild_Take — Request guild description/ranks/bank.
 * etheos: reader.GetInt()=session, reader.GetShort()=info type
 */
function Guild_Take(client: EOClient, reader: EoReader): void {
    if (!client.character) return;
    const char = client.character;
    if (!char.guildTag) return;

    const _session = reader.getInt();
    const infoType = reader.getShort();

    const guild = client.server.db.getGuild(char.guildTag);
    if (!guild) return;

    if (infoType === GUILD_INFO_DESCRIPTION) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Take);
        reply.addByte(PacketFamily.Guild);
        reply.addString(guild.description || '');
        client.send(reply);
    } else if (infoType === GUILD_INFO_RANKS) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Rank);
        reply.addByte(PacketFamily.Guild);
        const ranks = guild.ranks || ['Leader', 'Co-Leader', 'Officer', 'Veteran', 'Member', 'New', '', '', ''];
        for (const r of ranks) {
            reply.addString(r);
            reply.addByte(255);
        }
        client.send(reply);
    } else if (infoType === GUILD_INFO_BANK) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Sell);
        reply.addByte(PacketFamily.Guild);
        reply.addInt(guild.bank || 0);
        client.send(reply);
    }
}

/**
 * Guild_Buy — Deposit gold into guild bank.
 * etheos: reader.GetInt()=session, reader.GetInt()=amount
 */
function Guild_Buy(client: EOClient, reader: EoReader): void {
    if (!client.character) return;
    const char = client.character;
    if (!char.guildTag) return;

    const _session = reader.getInt();
    const amount = reader.getInt();

    const gold = char.inventory.find((i: any) => i.item_id === 1);
    if (!gold || gold.amount < amount) return;

    gold.amount -= amount;
    client.server.db.setInventoryItem(char.id, 1, gold.amount);
    client.server.db.depositGuildBank(char.guildTag, amount);

    const reply = new EoWriter();
    reply.addByte(PacketAction.Sell);
    reply.addByte(PacketFamily.Guild);
    reply.addInt(client.server.db.getGuild(char.guildTag)?.bank || 0);
    client.send(reply);
}

/**
 * Guild_Open — Look up guild info (public, from book).
 * etheos: reader.GetString() = guild tag
 */
function Guild_Open(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const tag = reader.getFixedString(reader.remaining).toUpperCase().trim();
    const guild = client.server.db.getGuild(tag);
    if (!guild) return;

    const members = client.server.db.getGuildMembers(tag);

    const reply = new EoWriter();
    reply.addByte(PacketAction.Open);
    reply.addByte(PacketFamily.Guild);
    reply.addString(tag);
    reply.addByte(255);
    reply.addString(guild.name);
    reply.addByte(255);
    reply.addString(guild.description || '');
    reply.addByte(255);

    for (const m of members) {
        reply.addChar(m.rank);
        reply.addByte(255);
        reply.addString(m.name);
        reply.addByte(255);
    }

    client.send(reply);
}

/**
 * Guild_Tell — Lookup a guild by name (search).
 * etheos: reader.GetString() = partial guild name
 */
function Guild_Tell(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const search = reader.getFixedString(reader.remaining);
    const results = client.server.db.searchGuilds(search);

    const reply = new EoWriter();
    reply.addByte(PacketAction.Tell);
    reply.addByte(PacketFamily.Guild);

    for (const g of results) {
        reply.addString(g.tag);
        reply.addByte(255);
        reply.addString(g.name);
        reply.addByte(255);
    }

    client.send(reply);
}

/**
 * Guild_Report — Lookup member info.
 */
function Guild_Report(client: EOClient, reader: EoReader): void {
    // Same as Guild_Open basically
    Guild_Open(client, reader);
}

/**
 * Guild_Kick — Remove a member from the guild.
 * etheos: reader.GetInt()=session, reader.GetEndString()=name
 */
function Guild_Kick(client: EOClient, reader: EoReader): void {
    if (!client.character) return;
    const char = client.character;
    if (!char.guildTag || char.guildRankNum > 1) return;

    const _session = reader.getInt();
    const name = reader.getFixedString(reader.remaining).toLowerCase();

    const member = client.server.db.getGuildMember(char.guildTag, name);
    if (!member) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply);
        reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_REMOVE_NOT_MEMBER);
        client.send(reply);
        return;
    }

    if (member.rank <= char.guildRankNum) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply);
        reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_REMOVE_LEADER);
        client.send(reply);
        return;
    }

    client.server.db.removeGuildMember(char.guildTag, name);

    // If target is online, clear their guild
    for (const [, c] of client.server.clients) {
        if (c.character?.name.toLowerCase() === name) {
            c.character.guildTag = '   ';
            c.character.guildName = '';
            c.character.guildRank = '';
            c.character.guildRankNum = 0;
            client.server.db.updateCharacterGuild(c.character.id, '   ', '', '', 0);
            break;
        }
    }

    const reply = new EoWriter();
    reply.addByte(PacketAction.Reply);
    reply.addByte(PacketFamily.Guild);
    reply.addShort(GUILD_REMOVED);
    client.send(reply);
}

/**
 * Guild_Rank — Set a member's rank.
 * etheos: reader.GetInt()=session, reader.GetChar()=rank, reader.GetEndString()=name
 */
function Guild_Rank(client: EOClient, reader: EoReader): void {
    if (!client.character) return;
    const char = client.character;
    if (!char.guildTag || char.guildRankNum > 1) return;

    const _session = reader.getInt();
    const rank = reader.getChar();
    const name = reader.getFixedString(reader.remaining).toLowerCase();

    if (rank < 0 || rank > 9) return;

    const member = client.server.db.getGuildMember(char.guildTag, name);
    if (!member) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply);
        reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_RANKING_NOT_MEMBER);
        client.send(reply);
        return;
    }

    if (member.rank === 0 && rank !== 0) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply);
        reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_RANKING_LEADER);
        client.send(reply);
        return;
    }

    client.server.db.setGuildMemberRank(char.guildTag, name, rank);

    // Update online character
    for (const [, c] of client.server.clients) {
        if (c.character?.name.toLowerCase() === name) {
            c.character.guildRankNum = rank;
            break;
        }
    }

    const reply = new EoWriter();
    reply.addByte(PacketAction.Reply);
    reply.addByte(PacketFamily.Guild);
    reply.addShort(GUILD_UPDATED);
    client.send(reply);
}

/**
 * Guild_Junk — Disband the guild.
 */
function Guild_Junk(client: EOClient, _reader: EoReader): void {
    if (!client.character) return;
    const char = client.character;
    if (!char.guildTag || char.guildRankNum !== 0) return;

    const tag = char.guildTag;

    // Clear all online members
    for (const [, c] of client.server.clients) {
        if (c.character?.guildTag === tag) {
            c.character.guildTag = '   ';
            c.character.guildName = '';
            c.character.guildRank = '';
            c.character.guildRankNum = 0;
            client.server.db.updateCharacterGuild(c.character.id, '   ', '', '', 0);
        }
    }

    client.server.db.deleteGuild(tag);

    Logger.warn('GUILD', `${char.name} disbanded guild [${tag}]`);
}

// Register handlers (matching etheos exactly)
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Request, Guild_Request, 'playing', 1.0);
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Accept, Guild_Accept, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Remove, Guild_Remove, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Agree, Guild_Agree, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Create, Guild_Request, 'playing', 1.0); // finalize creation
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Player, Guild_Player, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Take, Guild_Take, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Use, Guild_Use, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Buy, Guild_Buy, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Open, Guild_Open, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Tell, Guild_Tell, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Report, Guild_Report, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Junk, Guild_Junk, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Kick, Guild_Kick, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Rank, Guild_Rank, 'playing', 0);
