import { PacketFamily, PacketAction } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
/**
 * Global_Remove — User enabled whispers.
 * Global_Player — User disabled whispers.
 * Global_Open — User opened global tab (no-op).
 * Global_Close — User closed global tab (no-op).
 */
function Global_Remove(client, reader) {
    if (!client.character)
        return;
    client.character.whispers = true;
}
function Global_Player(client, reader) {
    if (!client.character)
        return;
    client.character.whispers = false;
}
function Global_Open(client, reader) {
    // No-op — client opened global tab
}
function Global_Close(client, reader) {
    // No-op — client closed global tab
}
PacketHandler.instance.register(PacketFamily.Global, PacketAction.Remove, Global_Remove, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Global, PacketAction.Player, Global_Player, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Global, PacketAction.Open, Global_Open, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Global, PacketAction.Close, Global_Close, 'playing', 0);
