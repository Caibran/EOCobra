import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

/**
 * Barber_Open — Player talks to a barber NPC.
 *
 * etheos: PACKET_BARBER, PACKET_OPEN
 * Read: GetShort(npcIndex)
 * Reply: BARBER:OPEN — AddInt(0/session)
 */
function Barber_Open(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const npcIndex = reader.getShort();
    // TODO: validate NPC type is barber

    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.Barber);
    writer.addInt(0); // session
    client.send(writer);
}

/**
 * Barber_Buy — Player buys a haircut.
 *
 * etheos: PACKET_BARBER, PACKET_BUY
 * Read: GetChar(hairStyle), GetChar(hairColor), GetInt(0/session)
 * Cost: barberBase + barberStep * max(level, 1)
 * Reply: BARBER:AGREE — AddInt(remainingGold), AddChar(hairStyle), AddChar(hairColor)
 * Broadcast: AVATAR:AGREE to nearby (appearance change)
 */
function Barber_Buy(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const hairStyle = reader.getChar();
    const hairColor = reader.getChar();

    const char = client.character;
    const extra = client.server.configLoader.extra;

    // Validate ranges
    if (hairStyle < 1 || hairStyle > extra.maxHairStyle) return;
    if (hairColor < 0 || hairColor > extra.maxHairColor) return;

    // Calculate cost
    const level = Math.max(char.level, 1);
    const cost = extra.barberBase + extra.barberStep * level;

    // Check gold
    const goldItem = char.inventory.find((i: any) => i.item_id === 1);
    const hasGold = goldItem ? goldItem.amount : 0;
    if (hasGold < cost) return;

    // Deduct gold
    goldItem!.amount -= cost;
    if (goldItem!.amount <= 0) {
        char.inventory = char.inventory.filter((i: any) => i.item_id !== 1);
    }
    client.server.db.setInventoryItem(char.id, 1, goldItem!.amount || 0);

    // Apply change
    char.hairstyle = hairStyle;
    char.haircolor = hairColor;
    client.server.db.setCharacterLook(char.id, char.hairstyle, char.haircolor);

    // Reply
    const writer = new EoWriter();
    writer.addByte(PacketAction.Agree);
    writer.addByte(PacketFamily.Barber);
    writer.addInt(goldItem!.amount || 0);
    writer.addChar(hairStyle);
    writer.addChar(hairColor);
    client.send(writer);

    // Broadcast appearance change
    const bw = new EoWriter();
    bw.addByte(PacketAction.Agree);
    bw.addByte(PacketFamily.Avatar);
    bw.addShort(client.id);
    bw.addChar(2); // SLOT_HAIR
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
