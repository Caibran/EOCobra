import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

// etheos sit states
const SIT_STAND = 0;
const SIT_CHAIR = 2;

/**
 * Chair_Request — Player sits in or stands from a chair.
 *
 * etheos: PACKET_CHAIR, PACKET_REQUEST
 * Read: GetChar(x), GetChar(y)
 * If standing → sit: CHAIR:PLAYER — AddShort(pid), AddChar(x), AddChar(y), AddChar(dir), AddChar(0)
 * If sitting in chair → stand: CHAIR:CLOSE — AddShort(pid), AddChar(x), AddChar(y)
 */
function Chair_Request(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const x = reader.getChar();
    const y = reader.getChar();
    const char = client.character;

    if (char.sitting !== SIT_CHAIR) {
        // Sit in chair — must be adjacent
        if (Math.abs(char.x - x) + Math.abs(char.y - y) > 1) return;

        // TODO: Validate chair tile spec and determine direction based on chair type

        // Determine direction based on relative position
        let dir = char.direction;
        if (char.y === y && char.x === x + 1) dir = 2; // LEFT
        else if (char.y === y && char.x === x - 1) dir = 3; // RIGHT
        else if (char.x === x && char.y === y + 1) dir = 0; // UP
        else if (char.x === x && char.y === y - 1) dir = 1; // DOWN

        char.x = x;
        char.y = y;
        char.direction = dir;
        char.sitting = SIT_CHAIR;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Player);
        writer.addByte(PacketFamily.Chair);
        writer.addShort(client.id);
        writer.addChar(x);
        writer.addChar(y);
        writer.addChar(dir);
        writer.addChar(0);
        client.send(writer);

        // Broadcast to nearby
        const broadcastWriter = new EoWriter();
        broadcastWriter.addByte(PacketAction.Player);
        broadcastWriter.addByte(PacketFamily.Chair);
        broadcastWriter.addShort(client.id);
        broadcastWriter.addChar(x);
        broadcastWriter.addChar(y);
        broadcastWriter.addChar(dir);
        broadcastWriter.addChar(0);

        for (const [, other] of client.server.clients) {
            if (other.id === client.id) continue;
            if (other.state !== ClientState.Playing) continue;
            if (other.character?.mapId !== char.mapId) continue;
            other.send(broadcastWriter);
        }
    } else {
        // Stand up from chair
        switch (char.direction) {
            case 0: char.y--; break; // UP
            case 1: char.y++; break; // DOWN
            case 2: char.x--; break; // LEFT
            case 3: char.x++; break; // RIGHT
        }
        char.sitting = SIT_STAND;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Close);
        writer.addByte(PacketFamily.Chair);
        writer.addShort(client.id);
        writer.addChar(char.x);
        writer.addChar(char.y);
        client.send(writer);

        // Broadcast
        const broadcastWriter = new EoWriter();
        broadcastWriter.addByte(PacketAction.Close);
        broadcastWriter.addByte(PacketFamily.Chair);
        broadcastWriter.addShort(client.id);
        broadcastWriter.addChar(char.x);
        broadcastWriter.addChar(char.y);

        for (const [, other] of client.server.clients) {
            if (other.id === client.id) continue;
            if (other.state !== ClientState.Playing) continue;
            if (other.character?.mapId !== char.mapId) continue;
            other.send(broadcastWriter);
        }
    }
}

PacketHandler.instance.register(PacketFamily.Chair, PacketAction.Request, Chair_Request, 'playing', 0.5);
