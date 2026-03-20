import { Logger } from '../utils/Logger.js';
import {
    PacketFamily,
    PacketAction,
    EoReader,
    EoWriter,
} from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';
import { writeCharacterListEntry } from './Login.js';
import { randInt } from '../utils/hash.js';
import type { CharacterRow } from '../db/Database.js';

const CHARACTER_EXISTS = 1;
const CHARACTER_FULL = 2;
const CHARACTER_NOT_APPROVED = 4;
const CHARACTER_OK = 5;
const CHARACTER_DELETED = 6;

/**
 * Valid character name: 4-12 chars, lowercase letters only.
 */
function isValidCharName(name: string): boolean {
    return /^[a-z]{4,12}$/.test(name);
}

/**
 * Character_Request — Start a character creation session.
 */
function Character_Request(client: EOClient, reader: EoReader): void {
    reader.chunkedReadingMode = true;
    const content = reader.getString();

    if (content !== 'NEW') {
        client.close();
        return;
    }

    client.charOpId = randInt(1, 65000);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Character);
    writer.addShort(client.charOpId);
    writer.addString('OK');

    client.send(writer);
}

/**
 * Character_Create — Create a new character in the database.
 */
function Character_Create(client: EOClient, reader: EoReader): void {
    const createId = reader.getShort();
    if (createId !== client.charOpId) {
        client.close();
        return;
    }

    const gender = reader.getShort();
    const hairstyle = reader.getShort();
    const haircolor = reader.getShort();
    const race = reader.getShort();
    reader.getByte(); // unknown

    // Read name as a break string (etheos: GetBreakString reads until 0xFF)
    // Can't use chunkedReadingMode here because chunkStart=0 would find the
    // already-consumed 0xFF separator byte before the name data.
    const rawBytes = reader.getBytes(reader.remaining);
    // Strip trailing 0xFF break byte if present
    let nameEnd = rawBytes.indexOf(0xFF);
    if (nameEnd === -1) nameEnd = rawBytes.length;
    const nameBytes = rawBytes.slice(0, nameEnd);
    const name = new TextDecoder('latin1').decode(nameBytes).toLowerCase();

    if (!client.player?.accountId) {
        client.close();
        return;
    }

    const db = client.server.db;
    const config = client.server.config;
    const accountId = client.player.accountId;
    const characters = db.getCharactersByAccount(accountId);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Character);

    const maxChars = config.limits.maxCharacters || 3;

    if (characters.length >= maxChars) {
        writer.addShort(CHARACTER_FULL);
    } else if (!isValidCharName(name)) {
        writer.addShort(CHARACTER_NOT_APPROVED);
    } else if (db.characterExists(name)) {
        writer.addShort(CHARACTER_EXISTS);
    } else {
        // Create the character in DB
        db.createCharacter(
            accountId, name,
            gender & 1, hairstyle, haircolor, race,
            config.character.defaultMap,
            config.character.defaultX,
            config.character.defaultY
        );

        // etheos: FirstCharacterAdmin — first character ever gets HGM
        if (client.server.configLoader.admin.firstCharacterAdmin && db.getAdminCount() === 0) {
            // Find the just-created character
            const newChars = db.getCharactersByAccount(accountId);
            const newChar = newChars.find((c: CharacterRow) => c.name === name);
            if (newChar) {
                db.setCharacterAdmin(newChar.id, 4); // ADMIN_HGM = 4
                Logger.log('ADMIN', `${name} has been given HGM admin status!`);
            }
        }

        Logger.log('WORLD', `Character created: ${name}`);

        // Reload character list
        const updatedChars = db.getCharactersByAccount(accountId);

        writer.addShort(CHARACTER_OK);
        writer.addChar(updatedChars.length);
        writer.addByte(1);
        writer.addByte(255);

        for (const char of updatedChars) {
            writeCharacterListEntry(writer, char);
        }
    }

    client.send(writer);
    client.charOpId = 0;
}

/**
 * Character_Take — Request to delete a character (get confirmation ID).
 */
function Character_Take(client: EOClient, reader: EoReader): void {
    const id = reader.getInt();
    if (!client.player?.accountId) { client.close(); return; }

    const db = client.server.db;
    const char = db.getCharacter(id);
    if (!char || char.account_id !== client.player.accountId) {
        client.close();
        return;
    }

    client.charOpId = randInt(1, 65000);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Player);
    writer.addByte(PacketFamily.Character);
    writer.addShort(client.charOpId);
    writer.addInt(id);

    client.send(writer);
}

/**
 * Character_Remove — Confirm character deletion.
 */
function Character_Remove(client: EOClient, reader: EoReader): void {
    const deleteId = reader.getShort();
    const id = reader.getInt();

    if (deleteId !== client.charOpId) {
        client.close();
        return;
    }

    if (!client.player?.accountId) { client.close(); return; }

    const db = client.server.db;
    const accountId = client.player.accountId;

    const char = db.getCharacter(id);
    if (!char || char.account_id !== accountId) {
        client.close();
        return;
    }

    db.deleteCharacter(id, accountId);
    Logger.log('WORLD', `Character deleted: ${char.name}`);

    const characters = db.getCharactersByAccount(accountId);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Character);
    writer.addShort(CHARACTER_DELETED);
    writer.addChar(characters.length);
    writer.addByte(1);
    writer.addByte(255);

    for (const c of characters) {
        writeCharacterListEntry(writer, c);
    }

    client.send(writer);
    client.charOpId = 0;
}

// Register handlers
PacketHandler.instance.register(PacketFamily.Character, PacketAction.Request, Character_Request, 'character_menu', 0);
PacketHandler.instance.register(PacketFamily.Character, PacketAction.Create, Character_Create, 'character_menu', 1.0);
PacketHandler.instance.register(PacketFamily.Character, PacketAction.Take, Character_Take, 'character_menu', 0);
PacketHandler.instance.register(PacketFamily.Character, PacketAction.Remove, Character_Remove, 'character_menu', 1.0);
