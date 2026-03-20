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
 * Spell_Request — Begin spell chant.
 *
 * Reference: EOEngine/src/handlers/Spell.cpp
 */
function Spell_Request(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const spellId = reader.getShort();
    const timestamp = reader.getThree();

    const char = client.character;

    // Check if character has this spell
    const hasSpell = char.spells.find((s: any) => s.spell_id === spellId);
    if (!hasSpell) return;

    // Check TP cost
    const spellData = client.server.gameData.getSpell(spellId);
    if (!spellData) return;

    // Store pending spell for casting
    char.pendingSpell = spellId;

    // Broadcast chant animation to nearby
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

/**
 * Spell_TargetSelf — Cast a spell on self.
 */
function Spell_TargetSelf(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const direction = reader.getChar();
    const timestamp = reader.getThree();
    const spellId = reader.getShort();

    const char = client.character;
    const spellData = client.server.gameData.getSpell(spellId);
    if (!spellData) return;

    // TODO: Apply spell effect (heal, buff, etc.)
    Logger.dim('SPELL', `${char.name} cast spell ${spellId} on self`);
}

/**
 * Spell_TargetOther — Cast a spell on another player.
 */
function Spell_TargetOther(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const victimType = reader.getChar(); // 1 = NPC, unknown for player
    const previousTimeStamp = reader.getChar();
    const timestamp = reader.getThree();
    const spellId = reader.getShort();
    const victimId = reader.getShort();

    const char = client.character;
    const spellData = client.server.gameData.getSpell(spellId);
    if (!spellData) return;

    // TODO: Apply damage / heal to target
    Logger.dim('SPELL', `${char.name} cast spell ${spellId} on target ${victimId}`);
}

/**
 * Spell_TargetGroup — Cast a group spell.
 */
function Spell_TargetGroup(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const timestamp = reader.getThree();
    const spellId = reader.getShort();

    // TODO: Apply group heal/buff
    Logger.dim('SPELL', `${client.character.name} cast group spell ${spellId}`);
}

// Register handlers
PacketHandler.instance.register(PacketFamily.Spell, PacketAction.Request, Spell_Request, 'playing', 0.3);
PacketHandler.instance.register(PacketFamily.Spell, PacketAction.TargetSelf, Spell_TargetSelf, 'playing', 0.3);
PacketHandler.instance.register(PacketFamily.Spell, PacketAction.TargetOther, Spell_TargetOther, 'playing', 0.3);
PacketHandler.instance.register(PacketFamily.Spell, PacketAction.TargetGroup, Spell_TargetGroup, 'playing', 0.3);
