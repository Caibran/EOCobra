import { PacketFamily, PacketAction, EoWriter, PlayersAcceptClientPacket, PlayersListClientPacket, PlayersRequestClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';

function Players_Accept(client, reader) {
    if (!client.character) return;

    const packet = PlayersAcceptClientPacket.deserialize(reader);
    const name = packet.name.toLowerCase();

    let target;
    for (const [, other] of client.server.clients) {
        if (other.state !== ClientState.Playing) continue;
        if (other.character?.name.toLowerCase() === name) { target = other; break; }
    }

    const writer = new EoWriter();
    if (target && target.character) {
        if (target.character.mapId === client.character.mapId) {
            writer.addByte(PacketAction.Pong);
        } else {
            writer.addByte(240);
        }
    } else {
        writer.addByte(PacketAction.Ping);
    }
    writer.addByte(PacketFamily.Players);
    writer.addString(name);
    client.send(writer);
}

function Players_List(client, reader) {
    const isFriendsList = false;
    const players = [];
    for (const [, other] of client.server.clients) {
        if (other.state !== ClientState.Playing) continue;
        if (!other.character) continue;
        players.push(other);
    }

    const writer = new EoWriter();
    writer.addByte(1);
    writer.addByte(PacketFamily.Init);
    writer.addChar(isFriendsList ? 11 : 2);
    writer.addShort(players.length);
    writer.addByte(255);

    for (const p of players) {
        const pc = p.character;
        writer.addString(pc.name); writer.addByte(255);
        if (!isFriendsList) {
            writer.addString(pc.title || ''); writer.addByte(255);
            writer.addChar(0);
            let icon = 0;
            if (pc.admin >= 4) icon = pc.party ? 10 : 5;
            else if (pc.admin >= 1) icon = pc.party ? 9 : 4;
            else if (pc.party) icon = 6;
            writer.addChar(icon);
            writer.addChar(pc.clas || 0);
            writer.addString(pc.guildTag || '   ');
            writer.addByte(255);
        } else {
            writer.addString(pc.name); writer.addByte(255);
        }
    }
    client.send(writer);
}

PacketHandler.instance.register(PacketFamily.Players, PacketAction.Accept, Players_Accept, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Players, PacketAction.List, Players_List, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Players, PacketAction.Request, Players_List, 'playing', 0);
