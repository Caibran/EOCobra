import { PacketFamily, PacketAction, EoWriter, MarriageOpenClientPacket, MarriageRequestClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';

function Marriage_Open(client, reader) {
    if (!client.character) return;

    const packet = MarriageOpenClientPacket.deserialize(reader);
    const npcIndex = packet.npcIndex;
    const char = client.character;
    const map = client.server.mapManager.get(char.mapId);
    if (!map) return;
    const npc = map.npcs.find(n => n.index === npcIndex && n.alive);
    if (!npc) return;
    const enfData = client.server.gameData.getNpc(npc.id);
    if (!enfData) return;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Open);
    writer.addByte(PacketFamily.Marriage);
    writer.addThree(enfData.behaviorId || 0);
    writer.addByte(255);
    writer.addString(char.partner || '');
    client.send(writer);
}

function Marriage_Request(client, reader) {
    if (!client.character) return;

    const packet = MarriageRequestClientPacket.deserialize(reader);
    const type = packet.requestType;
    const name = packet.name.toLowerCase();
    const char = client.character;
    const extra = client.server.configLoader.extra;

    if (type === 1) {
        if (char.partner) return;
        const cost = extra.marriagePrice;
        const goldItem = char.inventory.find((i) => i.item_id === 1);
        const hasGold = goldItem ? goldItem.amount : 0;
        if (hasGold < cost) return;

        let partner;
        for (const [, other] of client.server.clients) {
            if (other.state !== ClientState.Playing) continue;
            if (other.character?.name.toLowerCase() === name) { partner = other; break; }
        }
        if (!partner || !partner.character) return;

        char.fiance = partner.character.name;
        goldItem.amount -= cost;
        if (goldItem.amount <= 0) char.inventory = char.inventory.filter((i) => i.item_id !== 1);
        client.server.db.setInventoryItem(char.id, 1, goldItem.amount || 0);

        const writer = new EoWriter();
        writer.addByte(PacketAction.Reply);
        writer.addByte(PacketFamily.Marriage);
        writer.addShort(cost);
        client.send(writer);
    } else if (type === 2) {
        if (!char.partner) return;
        const cost = extra.divorcePrice;
        const goldItem = char.inventory.find((i) => i.item_id === 1);
        const hasGold = goldItem ? goldItem.amount : 0;
        if (hasGold < cost) return;

        goldItem.amount -= cost;
        if (goldItem.amount <= 0) char.inventory = char.inventory.filter((i) => i.item_id !== 1);
        client.server.db.setInventoryItem(char.id, 1, goldItem.amount || 0);

        const partnerName = char.partner;
        char.partner = '';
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
