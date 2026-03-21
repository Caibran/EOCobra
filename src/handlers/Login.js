import { Logger } from '../utils/Logger.js';
import { PacketFamily, PacketAction, EoWriter, LoginRequestClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';
import { checkPassword } from '../utils/hash.js';

const LOGIN_WRONG_USER = 1;
const LOGIN_WRONG_USERPASS = 2;
const LOGIN_OK = 3;
const LOGIN_ACCOUNT_BANNED = 4;
const LOGIN_LOGGEDIN = 5;
const LOGIN_BUSY = 6;

/**
 * Serialize a character list row into an EoWriter for the login reply.
 */
function writeCharacterListEntry(writer, char) {
    writer.addString(char.name);
    writer.addByte(255);
    writer.addInt(char.id);
    writer.addChar(char.level);
    writer.addChar(char.gender);
    writer.addChar(char.hairstyle);
    writer.addChar(char.haircolor);
    writer.addChar(char.race);
    writer.addChar(char.admin);
    for (let i = 0; i < 5; i++) writer.addShort(0);
    writer.addByte(255);
}

/**
 * Login_Request — Authenticate user credentials, send character list from DB.
 */
function Login_Request(client, reader) {
    const packet = LoginRequestClientPacket.deserialize(reader);
    const username = packet.username.toLowerCase();
    const password = packet.password;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Login);

    const db = client.server.db;
    const account = db.getAccount(username);
    if (!account) {
        writer.addShort(LOGIN_WRONG_USER);
        writer.addString('NO');
        client.send(writer);
        return;
    }
    if (!checkPassword(account.salt, username, password, account.password)) {
        writer.addShort(LOGIN_WRONG_USERPASS);
        writer.addString('NO');
        client.send(writer);
        return;
    }

    // Check if already logged in
    for (const [, other] of client.server.clients) {
        if (other.id !== client.id && other.player?.accountId === account.id) {
            writer.addShort(LOGIN_LOGGEDIN);
            writer.addString('NO');
            client.send(writer);
            return;
        }
    }

    // Load characters
    const characters = db.getCharactersByAccount(account.id);
    writer.addShort(LOGIN_OK);
    writer.addChar(characters.length);
    writer.addByte(2);
    writer.addByte(255);
    for (const char of characters) {
        writeCharacterListEntry(writer, char);
    }
    client.send(writer);

    db.updateLastLogin(username);
    client.state = ClientState.LoggedIn;
    client.player = { accountId: account.id, username };
    Logger.log('AUTH', `${username} logged in with ${characters.length} character(s)`);
}

export { writeCharacterListEntry };

PacketHandler.instance.register(PacketFamily.Login, PacketAction.Request, Login_Request, 'menu', 1.0);
