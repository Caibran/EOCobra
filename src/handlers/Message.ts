import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

/**
 * Message_Ping — Client #ping request.
 *
 * etheos: PACKET_MESSAGE, PACKET_PING
 * Read: GetShort(something)
 * Reply: MESSAGE:PONG — AddShort(something)
 */
function Message_Ping(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const something = reader.getShort();

    const writer = new EoWriter();
    writer.addByte(PacketAction.Pong);
    writer.addByte(PacketFamily.Message);
    writer.addShort(something);
    client.send(writer);
}

PacketHandler.instance.register(PacketFamily.Message, PacketAction.Ping, Message_Ping, 'playing', 0);
