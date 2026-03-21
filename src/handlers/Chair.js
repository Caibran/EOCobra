import { PacketFamily, PacketAction, EoWriter, ChairRequestClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';

const SIT_STAND = 0;
const SIT_CHAIR = 2;

function Chair_Request(client, reader) {
    if (!client.character) return;

    const packet = ChairRequestClientPacket.deserialize(reader);
    const x = packet.coords.x;
    const y = packet.coords.y;
    const char = client.character;

    if (char.sitting !== SIT_CHAIR) {
        if (Math.abs(char.x - x) + Math.abs(char.y - y) > 1) return;

        let dir = char.direction;
        if (char.y === y && char.x === x + 1) dir = 2;
        else if (char.y === y && char.x === x - 1) dir = 3;
        else if (char.x === x && char.y === y + 1) dir = 0;
        else if (char.x === x && char.y === y - 1) dir = 1;

        char.x = x; char.y = y; char.direction = dir; char.sitting = SIT_CHAIR;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Player);
        writer.addByte(PacketFamily.Chair);
        writer.addShort(client.id);
        writer.addChar(x); writer.addChar(y); writer.addChar(dir); writer.addChar(0);
        client.send(writer);

        const broadcastWriter = new EoWriter();
        broadcastWriter.addByte(PacketAction.Player);
        broadcastWriter.addByte(PacketFamily.Chair);
        broadcastWriter.addShort(client.id);
        broadcastWriter.addChar(x); broadcastWriter.addChar(y); broadcastWriter.addChar(dir); broadcastWriter.addChar(0);
        for (const [, other] of client.server.clients) {
            if (other.id === client.id) continue;
            if (other.state !== ClientState.Playing) continue;
            if (other.character?.mapId !== char.mapId) continue;
            other.send(broadcastWriter);
        }
    } else {
        switch (char.direction) {
            case 0: char.y--; break;
            case 1: char.y++; break;
            case 2: char.x--; break;
            case 3: char.x++; break;
        }
        char.sitting = SIT_STAND;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Close);
        writer.addByte(PacketFamily.Chair);
        writer.addShort(client.id);
        writer.addChar(char.x); writer.addChar(char.y);
        client.send(writer);

        const broadcastWriter = new EoWriter();
        broadcastWriter.addByte(PacketAction.Close);
        broadcastWriter.addByte(PacketFamily.Chair);
        broadcastWriter.addShort(client.id);
        broadcastWriter.addChar(char.x); broadcastWriter.addChar(char.y);
        for (const [, other] of client.server.clients) {
            if (other.id === client.id) continue;
            if (other.state !== ClientState.Playing) continue;
            if (other.character?.mapId !== char.mapId) continue;
            other.send(broadcastWriter);
        }
    }
}

PacketHandler.instance.register(PacketFamily.Chair, PacketAction.Request, Chair_Request, 'playing', 0.5);
