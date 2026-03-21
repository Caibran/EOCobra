import { PacketFamily, PacketAction, EoWriter, BarberOpenClientPacket, BarberBuyClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';

function Barber_Open(client, reader) {
    if (!client.character) return;

    BarberOpenClientPacket.deserialize(reader);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.Barber);
    writer.addInt(0);
    client.send(writer);
}

function Barber_Buy(client, reader) {
    if (!client.character) return;

    const packet = BarberBuyClientPacket.deserialize(reader);
    const hairStyle = packet.hairStyle;
    const hairColor = packet.hairColor;

    const char = client.character;
    const extra = client.server.configLoader.extra;

    if (hairStyle < 1 || hairStyle > extra.maxHairStyle) return;
    if (hairColor < 0 || hairColor > extra.maxHairColor) return;

    const level = Math.max(char.level, 1);
    const cost = extra.barberBase + extra.barberStep * level;
    const goldItem = char.inventory.find((i) => i.item_id === 1);
    const hasGold = goldItem ? goldItem.amount : 0;
    if (hasGold < cost) return;

    goldItem.amount -= cost;
    if (goldItem.amount <= 0) char.inventory = char.inventory.filter((i) => i.item_id !== 1);
    client.server.db.setInventoryItem(char.id, 1, goldItem.amount || 0);

    char.hairstyle = hairStyle;
    char.haircolor = hairColor;
    client.server.db.setCharacterLook(char.id, char.hairstyle, char.haircolor);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Agree);
    writer.addByte(PacketFamily.Barber);
    writer.addInt(goldItem.amount || 0);
    writer.addChar(hairStyle);
    writer.addChar(hairColor);
    client.send(writer);

    const bw = new EoWriter();
    bw.addByte(PacketAction.Agree);
    bw.addByte(PacketFamily.Avatar);
    bw.addShort(client.id);
    bw.addChar(2);
    bw.addChar(0);
    bw.addChar(hairStyle);
    bw.addChar(hairColor);
    for (const [, other] of client.server.clients) {
        if (other.id === client.id) continue;
        if (other.state !== ClientState.Playing) continue;
        if (other.character?.mapId !== char.mapId) continue;
        other.send(bw);
    }
}

PacketHandler.instance.register(PacketFamily.Barber, PacketAction.Open, Barber_Open, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Barber, PacketAction.Buy, Barber_Buy, 'playing', 0.5);
