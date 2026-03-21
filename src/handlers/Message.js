import { PacketFamily, PacketAction, MessagePongServerPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';

/**
 * Message_Ping — Client #ping request.
 * Reply: MESSAGE:PONG
 */
function Message_Ping(client, reader) {
    if (!client.character) return;

    const reply = new MessagePongServerPacket();
    client.sendPacket(reply);
}

PacketHandler.instance.register(PacketFamily.Message, PacketAction.Ping, Message_Ping, 'playing', 0);
