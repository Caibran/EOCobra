import { PacketFamily, PacketAction, EoWriter, ItemType, ItemSubtype, ItemSpecial, PaperdollRequestClientPacket, PaperdollAddClientPacket, PaperdollRemoveClientPacket, } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { ClientState } from '../net/EOClient.js';

const PAPERDOLL_SLOTS = 15;
const ICON_NORMAL = 0;
const ICON_GM = 4;
const ICON_HGM = 5;
const ICON_PARTY = 6;
const ICON_GM_PARTY = 9;
const ICON_HGM_PARTY = 10;
const SLOT_CLOTHES = 1;

function itemTypeToSlot(type) {
    switch (type) {
        case ItemType.Weapon: return 8;
        case ItemType.Shield: return 7;
        case ItemType.Armor: return 4;
        case ItemType.Hat: return 6;
        case ItemType.Boots: return 0;
        case ItemType.Gloves: return 2;
        case ItemType.Accessory: return 1;
        case ItemType.Belt: return 3;
        case ItemType.Necklace: return 5;
        case ItemType.Ring: return 9;
        case ItemType.Armlet: return 11;
        case ItemType.Bracer: return 13;
        default: return -1;
    }
}

function isDualSlot(type) {
    return type === ItemType.Ring || type === ItemType.Armlet || type === ItemType.Bracer;
}

function getDualSlot2(type) {
    switch (type) {
        case ItemType.Ring: return 10;
        case ItemType.Armlet: return 12;
        case ItemType.Bracer: return 14;
        default: return -1;
    }
}

function getDollGraphic(server, itemId) {
    if (itemId <= 0) return 0;
    const eif = server.gameData.getItem(itemId);
    if (!eif) return 0;
    const gfx = eif.spec1;
    return (gfx === 65535) ? 0 : gfx;
}

function addPaperdollData(writer, server, paperdoll) {
    writer.addShort(getDollGraphic(server, paperdoll[0]));
    writer.addShort(getDollGraphic(server, paperdoll[4]));
    writer.addShort(getDollGraphic(server, paperdoll[6]));
    writer.addShort(getDollGraphic(server, paperdoll[8]));
    writer.addShort(getDollGraphic(server, paperdoll[7]));
}

function addStatData(writer, char) {
    writer.addShort(char.maxHp); writer.addShort(char.maxTp);
    writer.addShort(char.str); writer.addShort(char.intl); writer.addShort(char.wis);
    writer.addShort(char.agi); writer.addShort(char.con); writer.addShort(char.cha);
    writer.addShort(char.mindam); writer.addShort(char.maxdam);
    writer.addShort(char.accuracy); writer.addShort(char.evade); writer.addShort(char.armor);
}

function broadcastAvatarAgree(client) {
    const char = client.character;
    const writer = new EoWriter();
    writer.addByte(PacketAction.Agree);
    writer.addByte(PacketFamily.Avatar);
    writer.addShort(client.id);
    writer.addChar(SLOT_CLOTHES);
    writer.addChar(0);
    addPaperdollData(writer, client.server, char.paperdoll);
    for (const [, other] of client.server.clients) {
        if (other.id === client.id) continue;
        if (other.state !== ClientState.Playing) continue;
        if (other.character?.mapId !== char.mapId) continue;
        other.send(writer);
    }
}

function Paperdoll_Request(client, reader) {
    if (!client.character) return;

    const packet = PaperdollRequestClientPacket.deserialize(reader);
    const targetId = packet.playerId;

    let target;
    for (const [, otherClient] of client.server.clients) {
        if (otherClient.id === targetId && otherClient.state === ClientState.Playing) {
            target = otherClient;
            break;
        }
    }
    if (!target || !target.character) return;

    const char = target.character;
    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);
    writer.addByte(PacketFamily.Paperdoll);
    writer.addString(char.name); writer.addByte(255);
    writer.addString(''); writer.addByte(255);
    writer.addString(char.partner || ''); writer.addByte(255);
    writer.addString(char.title || ''); writer.addByte(255);
    writer.addString(char.guildName || ''); writer.addByte(255);
    writer.addString(char.guildRank || ''); writer.addByte(255);
    writer.addShort(target.id);
    writer.addChar(char.clas || 0);
    writer.addChar(char.gender);
    writer.addChar(0);
    for (let i = 0; i < PAPERDOLL_SLOTS; i++) writer.addShort(char.paperdoll[i] || 0);
    let icon = ICON_NORMAL;
    if (char.admin >= 4) icon = char.party ? ICON_HGM_PARTY : ICON_HGM;
    else if (char.admin >= 1) icon = char.party ? ICON_GM_PARTY : ICON_GM;
    else if (char.party) icon = ICON_PARTY;
    writer.addChar(icon);
    client.send(writer);
}

function Paperdoll_Add(client, reader) {
    if (!client.character) return;

    const packet = PaperdollAddClientPacket.deserialize(reader);
    const itemId = packet.itemId;
    const subloc = packet.subLoc;

    const char = client.character;
    const server = client.server;
    const invItem = char.inventory.find((i) => i.item_id === itemId);
    if (!invItem || invItem.amount < 1) return;

    const eif = server.gameData.getItem(itemId);
    if (!eif) return;

    if (eif.type === ItemType.Armor && eif.spec2 !== char.gender) return;
    if (char.level < eif.levelRequirement) return;
    if (eif.classRequirement > 0 && char.clas !== eif.classRequirement) return;
    if (char.str < eif.strRequirement) return;
    if (char.intl < eif.intRequirement) return;
    if (char.wis < eif.wisRequirement) return;
    if (char.agi < eif.agiRequirement) return;
    if (char.con < eif.conRequirement) return;
    if (char.cha < eif.chaRequirement) return;

    const baseSlot = itemTypeToSlot(eif.type);
    if (baseSlot === -1) return;

    let targetSlot = baseSlot;
    if (isDualSlot(eif.type)) {
        if (subloc === 1) targetSlot = getDualSlot2(eif.type);
        if (char.paperdoll[targetSlot] > 0) return;
    } else {
        if (char.paperdoll[targetSlot] > 0) return;
    }

    char.paperdoll[targetSlot] = itemId;
    server.db.setPaperdollSlot(char.id, targetSlot, itemId);
    invItem.amount--;
    if (invItem.amount <= 0) char.inventory = char.inventory.filter((i) => i.item_id !== itemId);
    server.db.setInventoryItem(char.id, itemId, invItem.amount || 0);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Agree);
    writer.addByte(PacketFamily.Paperdoll);
    writer.addShort(client.id);
    writer.addChar(SLOT_CLOTHES);
    writer.addChar(0);
    addPaperdollData(writer, server, char.paperdoll);
    writer.addShort(itemId);
    writer.addThree(invItem.amount || 0);
    writer.addChar(subloc);
    addStatData(writer, char);
    client.send(writer);
    broadcastAvatarAgree(client);
}

function Paperdoll_Remove(client, reader) {
    if (!client.character) return;

    const packet = PaperdollRemoveClientPacket.deserialize(reader);
    const itemId = packet.itemId;
    const subloc = packet.subLoc;

    const char = client.character;
    const server = client.server;
    const eif = server.gameData.getItem(itemId);
    if (eif && eif.special === ItemSpecial.Cursed) return;

    let slot = -1;
    for (let i = 0; i < PAPERDOLL_SLOTS; i++) {
        if (char.paperdoll[i] === itemId) {
            const isSubloc1 = (i === 10 || i === 12 || i === 14);
            if ((isSubloc1 ? 1 : 0) === subloc) { slot = i; break; }
        }
    }
    if (slot === -1) return;

    char.paperdoll[slot] = 0;
    server.db.setPaperdollSlot(char.id, slot, 0);
    const existing = char.inventory.find((i) => i.item_id === itemId);
    if (existing) { existing.amount++; }
    else { char.inventory.push({ item_id: itemId, amount: 1 }); }
    server.db.setInventoryItem(char.id, itemId, existing ? existing.amount : 1);

    const writer = new EoWriter();
    writer.addByte(PacketAction.Remove);
    writer.addByte(PacketFamily.Paperdoll);
    writer.addShort(client.id);
    writer.addChar(SLOT_CLOTHES);
    writer.addChar(0);
    addPaperdollData(writer, server, char.paperdoll);
    writer.addShort(itemId);
    writer.addChar(subloc);
    addStatData(writer, char);
    client.send(writer);
    broadcastAvatarAgree(client);
}

PacketHandler.instance.register(PacketFamily.Paperdoll, PacketAction.Request, Paperdoll_Request, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Paperdoll, PacketAction.Remove, Paperdoll_Remove, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Paperdoll, PacketAction.Add, Paperdoll_Add, 'playing', 0.5);
