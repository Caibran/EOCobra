import { Logger } from '../utils/Logger.js';
import { PacketFamily, PacketAction, EoWriter, AccountRequestClientPacket, AccountCreateClientPacket, AccountAgreeClientPacket, AccountReplyServerPacket, AccountReply, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { hashPassword, checkPassword, randInt } from '../utils/hash.js';

const ACCOUNT_EXISTS = 1;
const ACCOUNT_NOT_APPROVED = 2;
const ACCOUNT_CREATED = 3;
const ACCOUNT_CHANGE_FAILED = 5;
const ACCOUNT_CHANGED = 6;

/**
 * Valid username: 4-16 chars, lowercase letters and numbers only.
 */
function isValidName(name) {
    return /^[a-z][a-z0-9]{3,15}$/.test(name);
}

/**
 * Account_Request — Check if a username is available.
 */
function Account_Request(client, reader) {
    const packet = AccountRequestClientPacket.deserialize(reader);
    const username = packet.username.toLowerCase();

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
        if (client.getSeqStart() > 240) {
            client.accountReplyNewSequence();
        }
        client.createId = randInt(1, 65000);
        writer.addShort(client.createId);
        writer.addChar(client.getSeqStart());
        writer.addString('OK');
    }
    client.send(writer);
}

/**
 * Account_Create — Create a new account in the database.
 */
function Account_Create(client, reader) {
    const packet = AccountCreateClientPacket.deserialize(reader);

    if (packet.sessionId !== client.createId) {
        client.close();
        return;
    }

    const username = packet.username.toLowerCase();
    const password = packet.password;
    const fullName = packet.fullName;
    const location = packet.location;
    const email = packet.email;
    const computerName = packet.computer;
    const hdid = packet.hdid;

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
function Account_Agree(client, reader) {
    const packet = AccountAgreeClientPacket.deserialize(reader);
    const username = packet.username.toLowerCase();
    const oldPassword = packet.oldPassword;
    const newPassword = packet.newPassword;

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
