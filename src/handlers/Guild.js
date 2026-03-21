import { Logger } from '../utils/Logger.js';
import { PacketFamily, PacketAction, EoWriter, GuildRequestClientPacket, GuildAcceptClientPacket, GuildRemoveClientPacket, GuildAgreeClientPacket, GuildCreateClientPacket, GuildPlayerClientPacket, GuildTakeClientPacket, GuildUseClientPacket, GuildBuyClientPacket, GuildOpenClientPacket, GuildReportClientPacket, GuildJunkClientPacket, GuildKickClientPacket, GuildRankClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';

const GUILD_CREATE_BEGIN = 1;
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

const GUILD_INFO_DESCRIPTION = 1;
const GUILD_INFO_RANKS = 2;
const GUILD_INFO_BANK = 3;

function Guild_Request(client, reader) {
    if (!client.character) return;

    const packet = GuildRequestClientPacket.deserialize(reader);
    const tag = (packet.guildTag || '').toUpperCase();
    const name = packet.guildName || '';
    const char = client.character;

    if (char.guildTag && char.guildTag.trim() !== '') return;

    if (tag.length < 2 || tag.length > 3 || name.length < 4 || name.length > 24) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply); reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_NOT_APPROVED);
        client.send(reply); return;
    }

    const existingGuild = client.server.db.getGuild(tag);
    if (existingGuild) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply); reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_EXISTS);
        client.send(reply); return;
    }

    const guildPrice = client.server.config.limits?.guildPrice || 50000;
    const gold = char.inventory.find((i) => i.item_id === 1);
    if (!gold || gold.amount < guildPrice) return;

    client.guildCreateTag = tag;
    client.guildCreateName = name;

    const reply = new EoWriter();
    reply.addByte(PacketAction.Reply); reply.addByte(PacketFamily.Guild);
    reply.addChar(GUILD_CREATE_BEGIN);
    client.send(reply);

    completeGuildCreation(client, tag, name);
}

function completeGuildCreation(client, tag, name) {
    const char = client.character;
    if (!char) return;
    const guildPrice = client.server.config.limits?.guildPrice || 50000;
    const gold = char.inventory.find((i) => i.item_id === 1);
    if (gold) {
        gold.amount -= guildPrice;
        if (gold.amount <= 0) char.inventory = char.inventory.filter((i) => i.item_id !== 1);
        client.server.db.setInventoryItem(char.id, 1, gold.amount || 0);
    }
    client.server.db.createGuild(tag, name, char.name);
    char.guildTag = tag; char.guildName = name; char.guildRank = 'Founder'; char.guildRankNum = 0;
    client.server.db.updateCharacterGuild(char.id, tag, name, 'Founder', 0);

    const reply = new EoWriter();
    reply.addByte(PacketAction.Create); reply.addByte(PacketFamily.Guild);
    reply.addShort(client.id); reply.addByte(255);
    reply.addString(tag); reply.addByte(255);
    reply.addString(name); reply.addByte(255);
    reply.addString('Founder'); reply.addByte(255);
    reply.addInt(gold?.amount || 0);
    client.send(reply);
    Logger.ok('GUILD', `${char.name} created guild: ${name} [${tag}]`);
}

function Guild_Accept(client, _reader) {
    GuildAcceptClientPacket.deserialize(_reader);
}

function Guild_Remove(client, _reader) {
    if (!client.character) return;
    GuildRemoveClientPacket.deserialize(_reader);
    const char = client.character;
    if (!char.guildTag || char.guildTag.trim() === '') return;
    client.server.db.removeGuildMember(char.guildTag, char.name);
    char.guildTag = '   '; char.guildName = ''; char.guildRank = ''; char.guildRankNum = 0;
    client.server.db.updateCharacterGuild(char.id, '   ', '', '', 0);
    const reply = new EoWriter();
    reply.addByte(PacketAction.Reply); reply.addByte(PacketFamily.Guild);
    reply.addShort(GUILD_REMOVED);
    client.send(reply);
    Logger.log('GUILD', `${char.name} left their guild`);
}

function Guild_Agree(client, reader) {
    if (!client.character) return;
    const packet = GuildAgreeClientPacket.deserialize(reader);
    const char = client.character;
    if (!char.guildTag || char.guildRankNum > 1) return;

    const infoType = packet.infoType;
    if (infoType === GUILD_INFO_DESCRIPTION) {
        const description = packet.content || '';
        client.server.db.updateGuildDescription(char.guildTag, description);
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply); reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_UPDATED);
        client.send(reply);
    } else if (infoType === GUILD_INFO_RANKS) {
        const ranks = packet.ranks || [];
        client.server.db.updateGuildRanks(char.guildTag, ranks);
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply); reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_UPDATED);
        client.send(reply);
    }
}

function Guild_Player(client, reader) {
    if (!client.character) return;
    const packet = GuildPlayerClientPacket.deserialize(reader);
    const char = client.character;
    if (char.guildTag && char.guildTag.trim() !== '') return;

    const tag = (packet.guildTag || '').toUpperCase();
    const recruiterName = (packet.recruiterName || '').toLowerCase();

    let recruiter;
    for (const [, c] of client.server.clients) {
        if (c.character?.name.toLowerCase() === recruiterName) { recruiter = c; break; }
    }

    if (!recruiter || !recruiter.character) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply); reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_RECRUITER_OFFLINE);
        client.send(reply); return;
    }
    if (recruiter.character.mapId !== char.mapId) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply); reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_RECRUITER_NOT_HERE);
        client.send(reply); return;
    }
    if (!recruiter.character.guildTag || recruiter.character.guildTag !== tag) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply); reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_RECRUITER_WRONG_GUILD);
        client.send(reply); return;
    }
    if (recruiter.character.guildRankNum > 1) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply); reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_NOT_RECRUITER);
        client.send(reply); return;
    }

    client.guildJoinTag = tag;
    const requestWriter = new EoWriter();
    requestWriter.addByte(PacketAction.Reply); requestWriter.addByte(PacketFamily.Guild);
    requestWriter.addShort(GUILD_JOIN_REQUEST);
    requestWriter.addShort(client.id);
    requestWriter.addString(char.name);
    recruiter.send(requestWriter);
}

function Guild_Use(client, reader) {
    if (!client.character) return;
    const packet = GuildUseClientPacket.deserialize(reader);
    const char = client.character;
    if (!char.guildTag || char.guildRankNum > 1) return;

    const joinerId = packet.playerId;
    const joiner = client.server.clients.get(joinerId);
    if (!joiner || !joiner.character) return;
    if (joiner.character.guildTag && joiner.character.guildTag.trim() !== '') return;
    if (joiner.guildJoinTag !== char.guildTag) return;

    const guild = client.server.db.getGuild(char.guildTag);
    if (!guild) return;

    joiner.character.guildTag = char.guildTag;
    joiner.character.guildName = char.guildName;
    joiner.character.guildRank = 'Member';
    joiner.character.guildRankNum = 9;
    client.server.db.updateCharacterGuild(joiner.character.id, char.guildTag, char.guildName, 'Member', 9);
    client.server.db.addGuildMember(char.guildTag, joiner.character.name, 9);

    const reply = new EoWriter();
    reply.addByte(PacketAction.Reply); reply.addByte(PacketFamily.Guild);
    reply.addShort(GUILD_UPDATED);
    client.send(reply);

    const joinReply = new EoWriter();
    joinReply.addByte(PacketAction.Create); joinReply.addByte(PacketFamily.Guild);
    joinReply.addShort(joiner.id); joinReply.addByte(255);
    joinReply.addString(char.guildTag); joinReply.addByte(255);
    joinReply.addString(char.guildName); joinReply.addByte(255);
    joinReply.addString('Member'); joinReply.addByte(255);
    joinReply.addInt(0);
    joiner.send(joinReply);
    joiner.guildJoinTag = undefined;
    Logger.log('GUILD', `${joiner.character.name} joined guild ${char.guildName}`);
}

function Guild_Take(client, reader) {
    if (!client.character) return;
    const packet = GuildTakeClientPacket.deserialize(reader);
    const char = client.character;
    if (!char.guildTag) return;

    const infoType = packet.infoType;
    const guild = client.server.db.getGuild(char.guildTag);
    if (!guild) return;

    if (infoType === GUILD_INFO_DESCRIPTION) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Take); reply.addByte(PacketFamily.Guild);
        reply.addString(guild.description || '');
        client.send(reply);
    } else if (infoType === GUILD_INFO_RANKS) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Rank); reply.addByte(PacketFamily.Guild);
        const ranks = guild.ranks || ['Leader', 'Co-Leader', 'Officer', 'Veteran', 'Member', 'New', '', '', ''];
        for (const r of ranks) { reply.addString(r); reply.addByte(255); }
        client.send(reply);
    } else if (infoType === GUILD_INFO_BANK) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Sell); reply.addByte(PacketFamily.Guild);
        reply.addInt(guild.bank || 0);
        client.send(reply);
    }
}

function Guild_Buy(client, reader) {
    if (!client.character) return;
    const packet = GuildBuyClientPacket.deserialize(reader);
    const char = client.character;
    if (!char.guildTag) return;

    const amount = packet.goldAmount;
    const gold = char.inventory.find((i) => i.item_id === 1);
    if (!gold || gold.amount < amount) return;

    gold.amount -= amount;
    client.server.db.setInventoryItem(char.id, 1, gold.amount);
    client.server.db.depositGuildBank(char.guildTag, amount);

    const reply = new EoWriter();
    reply.addByte(PacketAction.Sell); reply.addByte(PacketFamily.Guild);
    reply.addInt(client.server.db.getGuild(char.guildTag)?.bank || 0);
    client.send(reply);
}

function Guild_Open(client, reader) {
    if (!client.character) return;
    const packet = GuildOpenClientPacket.deserialize(reader);
    const tag = (packet.guildTag || '').toUpperCase().trim();
    const guild = client.server.db.getGuild(tag);
    if (!guild) return;

    const members = client.server.db.getGuildMembers(tag);
    const reply = new EoWriter();
    reply.addByte(PacketAction.Open); reply.addByte(PacketFamily.Guild);
    reply.addString(tag); reply.addByte(255);
    reply.addString(guild.name); reply.addByte(255);
    reply.addString(guild.description || ''); reply.addByte(255);
    for (const m of members) {
        reply.addChar(m.rank); reply.addByte(255);
        reply.addString(m.name); reply.addByte(255);
    }
    client.send(reply);
}

function Guild_Tell(client, reader) {
    if (!client.character) return;
    // GuildTellClientPacket not available; fall back to manual read
    const search = reader.getFixedString(reader.remaining);
    const results = client.server.db.searchGuilds(search);
    const reply = new EoWriter();
    reply.addByte(PacketAction.Tell); reply.addByte(PacketFamily.Guild);
    for (const g of results) {
        reply.addString(g.tag); reply.addByte(255);
        reply.addString(g.name); reply.addByte(255);
    }
    client.send(reply);
}

function Guild_Report(client, reader) {
    if (!client.character) return;
    GuildReportClientPacket.deserialize(reader);
    Guild_Open(client, reader);
}

function Guild_Kick(client, reader) {
    if (!client.character) return;
    const packet = GuildKickClientPacket.deserialize(reader);
    const char = client.character;
    if (!char.guildTag || char.guildRankNum > 1) return;

    const name = (packet.memberId || '').toLowerCase();
    const member = client.server.db.getGuildMember(char.guildTag, name);
    if (!member) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply); reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_REMOVE_NOT_MEMBER);
        client.send(reply); return;
    }
    if (member.rank <= char.guildRankNum) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply); reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_REMOVE_LEADER);
        client.send(reply); return;
    }

    client.server.db.removeGuildMember(char.guildTag, name);
    for (const [, c] of client.server.clients) {
        if (c.character?.name.toLowerCase() === name) {
            c.character.guildTag = '   '; c.character.guildName = '';
            c.character.guildRank = ''; c.character.guildRankNum = 0;
            client.server.db.updateCharacterGuild(c.character.id, '   ', '', '', 0);
            break;
        }
    }
    const reply = new EoWriter();
    reply.addByte(PacketAction.Reply); reply.addByte(PacketFamily.Guild);
    reply.addShort(GUILD_REMOVED);
    client.send(reply);
}

function Guild_Rank(client, reader) {
    if (!client.character) return;
    const packet = GuildRankClientPacket.deserialize(reader);
    const char = client.character;
    if (!char.guildTag || char.guildRankNum > 1) return;

    const rank = packet.rank;
    const name = (packet.memberId || '').toLowerCase();
    if (rank < 0 || rank > 9) return;

    const member = client.server.db.getGuildMember(char.guildTag, name);
    if (!member) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply); reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_RANKING_NOT_MEMBER);
        client.send(reply); return;
    }
    if (member.rank === 0 && rank !== 0) {
        const reply = new EoWriter();
        reply.addByte(PacketAction.Reply); reply.addByte(PacketFamily.Guild);
        reply.addShort(GUILD_RANKING_LEADER);
        client.send(reply); return;
    }

    client.server.db.setGuildMemberRank(char.guildTag, name, rank);
    for (const [, c] of client.server.clients) {
        if (c.character?.name.toLowerCase() === name) { c.character.guildRankNum = rank; break; }
    }
    const reply = new EoWriter();
    reply.addByte(PacketAction.Reply); reply.addByte(PacketFamily.Guild);
    reply.addShort(GUILD_UPDATED);
    client.send(reply);
}

function Guild_Junk(client, _reader) {
    if (!client.character) return;
    GuildJunkClientPacket.deserialize(_reader);
    const char = client.character;
    if (!char.guildTag || char.guildRankNum !== 0) return;
    const tag = char.guildTag;
    for (const [, c] of client.server.clients) {
        if (c.character?.guildTag === tag) {
            c.character.guildTag = '   '; c.character.guildName = '';
            c.character.guildRank = ''; c.character.guildRankNum = 0;
            client.server.db.updateCharacterGuild(c.character.id, '   ', '', '', 0);
        }
    }
    client.server.db.deleteGuild(tag);
    Logger.warn('GUILD', `${char.name} disbanded guild [${tag}]`);
}

PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Request, Guild_Request, 'playing', 1.0);
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Accept, Guild_Accept, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Remove, Guild_Remove, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Agree, Guild_Agree, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Guild, PacketAction.Create, Guild_Request, 'playing', 1.0);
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
