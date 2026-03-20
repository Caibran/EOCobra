import { Logger } from '../utils/Logger.js';
import {
    PacketFamily,
    PacketAction,
    EoReader,
    EoWriter,
} from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';
import { hashPassword, checkPassword, randInt } from '../utils/hash.js';

const ACCOUNT_EXISTS = 1;
const ACCOUNT_NOT_APPROVED = 2;
const ACCOUNT_CREATED = 3;
const ACCOUNT_CHANGE_FAILED = 5;
const ACCOUNT_CHANGED = 6;

/**
 * Valid username: 4-16 chars, lowercase letters and numbers only.
 */
function isValidName(name: string): boolean {
    return /^[a-z][a-z0-9]{3,15}$/.test(name);
}

/**
 * Account_Request — Check if a username is available.
 * Uses SQLite database for persistent checking.
 */
function Account_Request(client: EOClient, reader: EoReader): void {
    const username = reader.getFixedString(reader.remaining).toLowerCase();

    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Account);

    if (!isValidName(username)) {
        writer.addShort(ACCOUNT_NOT_APPROVED);
        writer.addString('NO');
    } else if (client.server.db.accountExists(username)) {
        writer.addShort(ACCOUNT_EXISTS);
        writer.addString('NO');
    } else {
        // etheos: if seq_start > 240, reset it
        if (client.getSeqStart() > 240) {
            client.accountReplyNewSequence();
        }

        client.createId = randInt(1, 65000);
        writer.addShort(client.createId);
        writer.addChar(client.getSeqStart());  // etheos: AddChar(GetSeqStart())
        writer.addString('OK');
    }

    client.send(writer);
}

/**
 * Account_Create — Create a new account in the database.
 */
function Account_Create(client: EOClient, reader: EoReader): void {
    reader.chunkedReadingMode = true;

    const createId = reader.getShort();
    reader.getByte(); // 255

    if (createId !== client.createId) {
        client.close();
        return;
    }

    reader.nextChunk();
    const username = reader.getString().toLowerCase();
    reader.nextChunk();
    const password = reader.getString();
    reader.nextChunk();
    const fullName = reader.getString();
    reader.nextChunk();
    const location = reader.getString();
    reader.nextChunk();
    const email = reader.getString();
    reader.nextChunk();
    const computerName = reader.getString();
    reader.nextChunk();
    const hdid = reader.getString();

    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Account);

    const db = client.server.db;

    if (db.accountExists(username)) {
        writer.addShort(ACCOUNT_EXISTS);
        writer.addString('NO');
    } else if (!isValidName(username)) {
        writer.addShort(ACCOUNT_NOT_APPROVED);
        writer.addString('NO');
    } else {
        const salt = 'eocobra';
        const hashedPass = hashPassword(salt, username, password);
        db.createAccount(username, hashedPass, salt, fullName, location, email, computerName, hdid);

        writer.addShort(ACCOUNT_CREATED);
        writer.addString('OK');

        Logger.log('AUTH', `Account created: ${username}`);
    }

    client.send(writer);
    client.createId = 0;
}

/**
 * Account_Agree — Change password using the database.
 */
function Account_Agree(client: EOClient, reader: EoReader): void {
    reader.chunkedReadingMode = true;

    const username = reader.getString().toLowerCase();
    reader.nextChunk();
    const oldPassword = reader.getString();
    reader.nextChunk();
    const newPassword = reader.getString();

    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Account);

    const db = client.server.db;
    const account = db.getAccount(username);

    if (!account || !checkPassword(account.salt, username, oldPassword, account.password)) {
        writer.addShort(ACCOUNT_CHANGE_FAILED);
        writer.addString('NO');
    } else {
        const newHash = hashPassword(account.salt, username, newPassword);
        db.updatePassword(username, newHash);
        writer.addShort(ACCOUNT_CHANGED);
        writer.addString('OK');
        Logger.dim('AUTH', `Password changed: ${username}`);
    }

    client.send(writer);
}

// Register handlers
PacketHandler.instance.register(PacketFamily.Account, PacketAction.Request, Account_Request, 'menu', 0.5);
PacketHandler.instance.register(PacketFamily.Account, PacketAction.Create, Account_Create, 'menu', 1.0);
PacketHandler.instance.register(PacketFamily.Account, PacketAction.Agree, Account_Agree, 'character_menu', 1.0);
