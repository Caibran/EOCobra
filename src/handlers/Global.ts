import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

/**
 * Global_Remove — User enabled whispers.
 * Global_Player — User disabled whispers.
 * Global_Open — User opened global tab (no-op).
 * Global_Close — User closed global tab (no-op).
 */
function Global_Remove(client: EOClient, reader: EoReader): void {
    if (!client.character) return;
    client.character.whispers = true;
}

function Global_Player(client: EOClient, reader: EoReader): void {
    if (!client.character) return;
    client.character.whispers = false;
}

function Global_Open(client: EOClient, reader: EoReader): void {
    // No-op — client opened global tab
}

function Global_Close(client: EOClient, reader: EoReader): void {
    // No-op — client closed global tab
}

PacketHandler.instance.register(PacketFamily.Global, PacketAction.Remove, Global_Remove, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Global, PacketAction.Player, Global_Player, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Global, PacketAction.Open, Global_Open, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Global, PacketAction.Close, Global_Close, 'playing', 0);
