import { PacketFamily, PacketAction, EoWriter, JukeboxOpenClientPacket, JukeboxMsgClientPacket, JukeboxUseClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';

function Jukebox_Open(client, reader) {
    if (!client.character) return;

    const packet = JukeboxOpenClientPacket.deserialize(reader);
    const extra = client.server.configLoader.extra;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.Jukebox);
    writer.addShort(extra.jukeboxSongs);
    client.send(writer);
}

function Jukebox_Msg(client, reader) {
    if (!client.character) return;

    const packet = JukeboxMsgClientPacket.deserialize(reader);
    const song = packet.trackId;
    const char = client.character;
    const extra = client.server.configLoader.extra;
    if (song < 1 || song > extra.jukeboxSongs) return;

    const goldItem = char.inventory.find((i) => i.item_id === 1);
    const hasGold = goldItem ? goldItem.amount : 0;
    if (hasGold < extra.jukeboxPrice) return;

    goldItem.amount -= extra.jukeboxPrice;
    if (goldItem.amount <= 0) char.inventory = char.inventory.filter((i) => i.item_id !== 1);
    client.server.db.setInventoryItem(char.id, 1, goldItem.amount || 0);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Jukebox);
    writer.addInt(goldItem.amount || 0);
    client.send(writer);

    const bw = new EoWriter();
    bw.addByte(PacketAction.Player);
    bw.addByte(PacketFamily.Jukebox);
    bw.addChar(song);
    for (const [, other] of client.server.clients) {
        if (other.state !== ClientState.Playing) continue;
        if (other.character?.mapId !== char.mapId) continue;
        other.send(bw);
    }
}

function Jukebox_Use(client, reader) {
    if (!client.character) return;

    const packet = JukeboxUseClientPacket.deserialize(reader);
    const instrument = packet.instrumentId;
    const note = packet.noteId;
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
