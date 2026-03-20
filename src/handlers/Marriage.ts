import { PacketFamily, PacketAction, EoReader, EoWriter } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

/**
 * Marriage_Open — Player talks to a law NPC for marriage proposal.
 *
 * etheos: PACKET_MARRIAGE, PACKET_OPEN
 * Read: GetShort(npcIndex)
 * Reply: MARRIAGE:OPEN — AddThree(vendorId), AddByte(255), AddString(partnerName)
 */
function Marriage_Open(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const npcIndex = reader.getShort();
    const char = client.character;

    const map = client.server.mapManager.get(char.mapId);
    if (!map) return;

    const npc = map.npcs.find(n => n.index === npcIndex && n.alive);
    if (!npc) return;

    // etheos: ENF::Law = 9  
    const enfData = client.server.gameData.getNpc(npc.id);
    if (!enfData) return;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.Marriage);
    writer.addThree(enfData.behaviorId || 0);
    writer.addByte(255);
    writer.addString(char.partner || ''); // current partner name, empty if single
    client.send(writer);
}

/**
 * Marriage_Request — Player proposes to another player.
 *
 * etheos: PACKET_MARRIAGE, PACKET_REQUEST
 * Read: GetChar(type:1=propose/2=divorce), GetInt(npcId), GetByte(255), GetEndString(name)
 * Reply depends on type:
 *   Propose: Validates fiance, gold cost. MARRIAGE:REPLY — AddShort(cost)
 *   Divorce: Validates partner, gold cost. Sets partner to empty.
 */
function Marriage_Request(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const type = reader.getChar();
    const npcId = reader.getInt();
    reader.getByte(); // break byte
    const name = reader.getString().toLowerCase();

    const char = client.character;
    const extra = client.server.configLoader.extra;

    if (type === 1) {
        // Propose
        if (char.partner) return; // Already married

        const cost = extra.marriagePrice;
        const goldItem = char.inventory.find((i: any) => i.item_id === 1);
        const hasGold = goldItem ? goldItem.amount : 0;
        if (hasGold < cost) return;

        // Find partner
        let partner: EOClient | undefined;
        for (const [, other] of client.server.clients) {
            if (other.state !== ClientState.Playing) continue;
            if (other.character?.name.toLowerCase() === name) {
                partner = other;
                break;
            }
        }
        if (!partner || !partner.character) return;

        // Set fiance
        char.fiance = partner.character.name;

        // Deduct gold
        goldItem!.amount -= cost;
        if (goldItem!.amount <= 0) {
            char.inventory = char.inventory.filter((i: any) => i.item_id !== 1);
        }
        client.server.db.setInventoryItem(char.id, 1, goldItem!.amount || 0);

        const writer = new EoWriter();
        writer.addByte(PacketAction.Reply);
        writer.addByte(PacketFamily.Marriage);
        writer.addShort(cost);
        client.send(writer);

    } else if (type === 2) {
        // Divorce
        if (!char.partner) return;

        const cost = extra.divorcePrice;
        const goldItem = char.inventory.find((i: any) => i.item_id === 1);
        const hasGold = goldItem ? goldItem.amount : 0;
        if (hasGold < cost) return;

        goldItem!.amount -= cost;
        if (goldItem!.amount <= 0) {
            char.inventory = char.inventory.filter((i: any) => i.item_id !== 1);
        }
        client.server.db.setInventoryItem(char.id, 1, goldItem!.amount || 0);

        // Clear partner on both sides
        const partnerName = char.partner;
        char.partner = '';

        // Find online partner and clear their side too
        for (const [, other] of client.server.clients) {
            if (other.state !== ClientState.Playing) continue;
            if (other.character?.name.toLowerCase() === partnerName.toLowerCase()) {
                other.character.partner = '';
                break;
            }
        }

        const writer = new EoWriter();
        writer.addByte(PacketAction.Reply);
        writer.addByte(PacketFamily.Marriage);
        writer.addShort(cost);
        client.send(writer);
    }
}

PacketHandler.instance.register(PacketFamily.Marriage, PacketAction.Open, Marriage_Open, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Marriage, PacketAction.Request, Marriage_Request, 'playing', 0.5);
