import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

/**
 * Jukebox_Open — Player interacts with a jukebox tile.
 * Jukebox_Msg — Player plays a song on the jukebox.
 * Jukebox_Use — Bard instrument playing.
 */
function Jukebox_Open(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const x = reader.getChar();
    const y = reader.getChar();

    // TODO: Validate jukebox tile
    const extra = client.server.configLoader.extra;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.Jukebox);
    writer.addShort(extra.jukeboxSongs); // map MFX file ID (or song count)
    client.send(writer);
}

function Jukebox_Msg(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const x = reader.getChar();
    const y = reader.getChar();
    const song = reader.getShort();

    const char = client.character;
    const extra = client.server.configLoader.extra;

    if (song < 1 || song > extra.jukeboxSongs) return;

    // Check gold
    const goldItem = char.inventory.find((i: any) => i.item_id === 1);
    const hasGold = goldItem ? goldItem.amount : 0;
    if (hasGold < extra.jukeboxPrice) return;

    // Deduct gold
    goldItem!.amount -= extra.jukeboxPrice;
    if (goldItem!.amount <= 0) {
        char.inventory = char.inventory.filter((i: any) => i.item_id !== 1);
    }
    client.server.db.setInventoryItem(char.id, 1, goldItem!.amount || 0);

    // Reply to sender
    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Jukebox);
    writer.addInt(goldItem!.amount || 0);
    client.send(writer);

    // Broadcast music to map
    const bw = new EoWriter();
    bw.addByte(PacketAction.Player);
    bw.addByte(PacketFamily.Jukebox);
    bw.addChar(song); // mfx id

    for (const [, other] of client.server.clients) {
        if (other.state !== ClientState.Playing) continue;
        if (other.character?.mapId !== char.mapId) continue;
        other.send(bw);
    }
}

function Jukebox_Use(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const instrument = reader.getChar();
    const note = reader.getChar();

    // Broadcast bard playing to nearby
    const char = client.character;

    const bw = new EoWriter();
    bw.addByte(PacketAction.Agree);
    bw.addByte(PacketFamily.Jukebox);
    bw.addShort(client.id);
    bw.addChar(instrument);
    bw.addChar(note);
    bw.addChar(char.direction);

    for (const [, other] of client.server.clients) {
        if (other.id === client.id) continue;
        if (other.state !== ClientState.Playing) continue;
        if (other.character?.mapId !== char.mapId) continue;
        other.send(bw);
    }
}

PacketHandler.instance.register(PacketFamily.Jukebox, PacketAction.Open, Jukebox_Open, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Jukebox, PacketAction.Msg, Jukebox_Msg, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Jukebox, PacketAction.Use, Jukebox_Use, 'playing', 0.5);
