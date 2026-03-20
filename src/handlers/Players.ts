import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

/**
 * Players_Accept — #find command to check if player is on same map.
 *
 * etheos: PACKET_PLAYERS, PACKET_ACCEPT
 * Read: GetEndString(name)
 * Reply: PLAYERS:PING (not found), PLAYERS:PONG (same map), PLAYERS:NET3 (different map)
 */
function Players_Accept(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const name = reader.getString().toLowerCase();

    let target: EOClient | undefined;
    for (const [, other] of client.server.clients) {
        if (other.state !== ClientState.Playing) continue;
        if (other.character?.name.toLowerCase() === name) {
            target = other;
            break;
        }
    }

    const writer = new EoWriter();

    if (target && target.character) {
        if (target.character.mapId === client.character!.mapId) {
            writer.addByte(PacketAction.Pong);   // same map
        } else {
            writer.addByte(240);   // NET3 - different map
        }
    } else {
        writer.addByte(PacketAction.Ping);       // not found
    }

    writer.addByte(PacketFamily.Players);
    writer.addString(name);
    client.send(writer);
}

/**
 * Players_List — Online player list (also handles PACKET_REQUEST).
 *
 * etheos: PACKET_F_INIT, PACKET_A_INIT reply
 * Format: AddChar(type), AddShort(online), AddByte(255),
 *   then per player: BreakString(name), BreakString(title), AddChar(0), AddChar(icon),
 *   AddChar(class), AddString(guildTag), AddByte(255)
 */
function Players_List(client: EOClient, reader: EoReader): void {
    const isFriendsList = false;

    const players: EOClient[] = [];
    for (const [, other] of client.server.clients) {
        if (other.state !== ClientState.Playing) continue;
        if (!other.character) continue;
        players.push(other);
    }

    const writer = new EoWriter();
    // etheos uses INIT packet family for player list
    writer.addByte(1);  // PacketAction (Init)
    writer.addByte(PacketFamily.Init);
    writer.addChar(isFriendsList ? 11 : 2); // INIT_FRIEND_LIST_PLAYERS : INIT_PLAYERS
    writer.addShort(players.length);
    writer.addByte(255);

    for (const p of players) {
        const pc = p.character!;
        writer.addString(pc.name); writer.addByte(255); // name

        if (!isFriendsList) {
            writer.addString(pc.title || ''); writer.addByte(255); // title
            writer.addChar(0);

            // Icon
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
