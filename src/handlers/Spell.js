import { Logger } from '../utils/Logger.js';
import { PacketFamily, PacketAction, EoWriter, SpellRequestClientPacket, SpellTargetSelfClientPacket, SpellTargetOtherClientPacket, SpellTargetGroupClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';

function Spell_Request(client, reader) {
    if (!client.character) return;

    const packet = SpellRequestClientPacket.deserialize(reader);
    const spellId = packet.spellId;
    const char = client.character;

    const hasSpell = char.spells.find((s) => s.spell_id === spellId);
    if (!hasSpell) return;

    const spellData = client.server.gameData.getSpell(spellId);
    if (!spellData) return;

    char.pendingSpell = spellId;

    for (const [, otherClient] of client.server.clients) {
        if (otherClient.id === client.id) continue;
        if (otherClient.state !== ClientState.Playing) continue;
        if (otherClient.character?.mapId !== char.mapId) continue;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Request);
        writer.addByte(PacketFamily.Spell);
        writer.addShort(client.id);
        writer.addShort(spellId);
        otherClient.send(writer);
    }
}

function Spell_TargetSelf(client, reader) {
    if (!client.character) return;

    const packet = SpellTargetSelfClientPacket.deserialize(reader);
    const spellId = packet.spellId;
    const char = client.character;

    const spellData = client.server.gameData.getSpell(spellId);
    if (!spellData) return;

    // TODO: Apply spell effect (heal, buff, etc.)
    Logger.dim('SPELL', `${char.name} cast spell ${spellId} on self`);
}

function Spell_TargetOther(client, reader) {
    if (!client.character) return;

    const packet = SpellTargetOtherClientPacket.deserialize(reader);
    const spellId = packet.spellId;
    const victimId = packet.victimId;
    const char = client.character;

    const spellData = client.server.gameData.getSpell(spellId);
    if (!spellData) return;

    // TODO: Apply damage / heal to target
    Logger.dim('SPELL', `${char.name} cast spell ${spellId} on target ${victimId}`);
}

function Spell_TargetGroup(client, reader) {
    if (!client.character) return;

    const packet = SpellTargetGroupClientPacket.deserialize(reader);
    const spellId = packet.spellId;

    // TODO: Apply group heal/buff
    Logger.dim('SPELL', `${client.character.name} cast group spell ${spellId}`);
}

PacketHandler.instance.register(PacketFamily.Spell, PacketAction.Request, Spell_Request, 'playing', 0.3);
PacketHandler.instance.register(PacketFamily.Spell, PacketAction.TargetSelf, Spell_TargetSelf, 'playing', 0.3);
PacketHandler.instance.register(PacketFamily.Spell, PacketAction.TargetOther, Spell_TargetOther, 'playing', 0.3);
PacketHandler.instance.register(PacketFamily.Spell, PacketAction.TargetGroup, Spell_TargetGroup, 'playing', 0.3);
