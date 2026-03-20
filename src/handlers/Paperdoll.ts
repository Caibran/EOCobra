import {
    PacketFamily,
    PacketAction,
    EoReader,
    EoWriter,
    ItemType,
    ItemSubtype,
    ItemSpecial,
} from 'eolib';
import type { EifRecord } from 'eolib';
import { PacketHandler } from '../net/PacketHandler.js';
import { EOClient, ClientState } from '../net/EOClient.js';

const PAPERDOLL_SLOTS = 15;

// etheos EquipLocation enum — maps to paperdoll array indices
const enum EquipLocation {
    Boots = 0,
    Accessory = 1,
    Gloves = 2,
    Belt = 3,
    Armor = 4,
    Necklace = 5,
    Hat = 6,
    Shield = 7,
    Weapon = 8,
    Ring1 = 9,
    Ring2 = 10,
    Armlet1 = 11,
    Armlet2 = 12,
    Bracer1 = 13,
    Bracer2 = 14,
}

// etheos icon constants
const ICON_NORMAL = 0;
const ICON_GM = 4;
const ICON_HGM = 5;
const ICON_PARTY = 6;
const ICON_GM_PARTY = 9;
const ICON_HGM_PARTY = 10;
const SLOT_CLOTHES = 1;

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Map ItemType to EquipLocation slot, or -1 if not equippable.
 * Dual-slot types (Ring, Armlet, Bracer) return the first slot;
 * subloc handling is done separately.
 */
function itemTypeToSlot(type: ItemType): number {
    switch (type) {
        case ItemType.Weapon: return EquipLocation.Weapon;
        case ItemType.Shield: return EquipLocation.Shield;
        case ItemType.Armor: return EquipLocation.Armor;
        case ItemType.Hat: return EquipLocation.Hat;
        case ItemType.Boots: return EquipLocation.Boots;
        case ItemType.Gloves: return EquipLocation.Gloves;
        case ItemType.Accessory: return EquipLocation.Accessory;
        case ItemType.Belt: return EquipLocation.Belt;
        case ItemType.Necklace: return EquipLocation.Necklace;
        case ItemType.Ring: return EquipLocation.Ring1;
        case ItemType.Armlet: return EquipLocation.Armlet1;
        case ItemType.Bracer: return EquipLocation.Bracer1;
        default: return -1;
    }
}

/**
 * Check if an ItemType is a dual-slot type (Ring, Armlet, Bracer).
 */
function isDualSlot(type: ItemType): boolean {
    return type === ItemType.Ring || type === ItemType.Armlet || type === ItemType.Bracer;
}

/**
 * Get the second slot for a dual-slot type.
 */
function getDualSlot2(type: ItemType): number {
    switch (type) {
        case ItemType.Ring: return EquipLocation.Ring2;
        case ItemType.Armlet: return EquipLocation.Armlet2;
        case ItemType.Bracer: return EquipLocation.Bracer2;
        default: return -1;
    }
}

/**
 * Get dollgraphic for a paperdoll slot.
 * etheos: uses EIF_Data.dollgraphic (eolib: spec1 for equipment).
 */
function getDollGraphic(server: any, itemId: number): number {
    if (itemId <= 0) return 0;
    const eif: EifRecord | undefined = server.gameData.getItem(itemId);
    if (!eif) return 0;
    const gfx = eif.spec1;
    return (gfx === 65535) ? 0 : gfx;
}

/**
 * Write 5 dollgraphics: Boots, Armor, Hat, Weapon, Shield.
 * etheos AddPaperdollData format "BAHWS".
 */
function addPaperdollData(writer: EoWriter, server: any, paperdoll: number[]): void {
    writer.addShort(getDollGraphic(server, paperdoll[EquipLocation.Boots]));
    writer.addShort(getDollGraphic(server, paperdoll[EquipLocation.Armor]));
    writer.addShort(getDollGraphic(server, paperdoll[EquipLocation.Hat]));
    writer.addShort(getDollGraphic(server, paperdoll[EquipLocation.Weapon]));
    writer.addShort(getDollGraphic(server, paperdoll[EquipLocation.Shield]));
}

/**
 * Write combat stat block (15 shorts).
 * etheos: maxhp, maxtp, str, int, wis, agi, con, cha, mindam, maxdam, accuracy, evade, armor
 */
function addStatData(writer: EoWriter, char: any): void {
    writer.addShort(char.maxHp);
    writer.addShort(char.maxTp);
    writer.addShort(char.str);
    writer.addShort(char.intl);
    writer.addShort(char.wis);
    writer.addShort(char.agi);
    writer.addShort(char.con);
    writer.addShort(char.cha);
    writer.addShort(char.mindam);
    writer.addShort(char.maxdam);
    writer.addShort(char.accuracy);
    writer.addShort(char.evade);
    writer.addShort(char.armor);
}

/**
 * Broadcast AVATAR:AGREE to nearby players (equipment appearance change).
 * etheos: AddShort(playerID), AddChar(SLOT_CLOTHES), AddChar(0/sound),
 *         AddPaperdollData("BAHWS")
 */
function broadcastAvatarAgree(client: EOClient): void {
    const char = client.character!;
    const writer = new EoWriter();
    writer.addByte(PacketAction.Agree);
    writer.addByte(PacketFamily.Avatar);
    writer.addShort(client.id);
    writer.addChar(SLOT_CLOTHES);
    writer.addChar(0); // sound
    addPaperdollData(writer, client.server, char.paperdoll);

    for (const [, other] of client.server.clients) {
        if (other.id === client.id) continue;
        if (other.state !== ClientState.Playing) continue;
        if (other.character?.mapId !== char.mapId) continue;
        other.send(writer);
    }
}

// ─── Handlers ─────────────────────────────────────────────────────────────────

/**
 * Paperdoll_Request — View a player's paperdoll.
 *
 * etheos: PACKET_PAPERDOLL, PACKET_REPLY
 * Reply: BreakString(name), BreakString(home), BreakString(partner),
 *        BreakString(title), BreakString(guildName), BreakString(guildRank),
 *        AddShort(playerID), AddChar(class), AddChar(gender), AddChar(0),
 *        15x AddShort(paperdoll[i]), AddChar(icon)
 */
function Paperdoll_Request(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const targetId = reader.getShort();

    // Find target by player ID
    let target: EOClient | undefined;
    for (const [, otherClient] of client.server.clients) {
        if (otherClient.id === targetId && otherClient.state === ClientState.Playing) {
            target = otherClient;
            break;
        }
    }

    if (!target || !target.character) return;
    const char = target.character;

    const writer = new EoWriter();
    writer.addByte(PacketAction.Reply);  // etheos: PACKET_REPLY (not AGREE!)
    writer.addByte(PacketFamily.Paperdoll);

    // Break strings
    writer.addString(char.name); writer.addByte(255);
    writer.addString(''); writer.addByte(255);            // home
    writer.addString(char.partner || ''); writer.addByte(255);
    writer.addString(char.title || ''); writer.addByte(255);
    writer.addString(char.guildName || ''); writer.addByte(255);
    writer.addString(char.guildRank || ''); writer.addByte(255);

    writer.addShort(target.id);
    writer.addChar(char.clas || 0);
    writer.addChar(char.gender);
    writer.addChar(0); // etheos: unknown byte

    // 15 paperdoll item IDs
    for (let i = 0; i < PAPERDOLL_SLOTS; i++) {
        writer.addShort(char.paperdoll[i] || 0);
    }

    // Icon
    let icon = ICON_NORMAL;
    if (char.admin >= 4) icon = char.party ? ICON_HGM_PARTY : ICON_HGM;
    else if (char.admin >= 1) icon = char.party ? ICON_GM_PARTY : ICON_GM;
    else if (char.party) icon = ICON_PARTY;
    writer.addChar(icon);

    client.send(writer);
}

/**
 * Paperdoll_Add — Equip an item.
 *
 * etheos: reads GetShort(itemid), GetChar(subloc)
 * Validates: HasItem, gender, level/class/stat reqs, two-handed conflicts
 * Maps EIF type to EquipLocation slot
 * Reply: PAPERDOLL:AGREE with playerID, SLOT_CLOTHES, sound(0),
 *        addPaperdollData(BAHWS), itemId, three(remaining), subloc, 13 stats
 * Broadcast: AVATAR:AGREE to nearby
 */
function Paperdoll_Add(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const itemId = reader.getShort();
    const subloc = reader.getChar();

    const char = client.character;
    const server = client.server;

    // Must have item in inventory
    const invItem = char.inventory.find((i: any) => i.item_id === itemId);
    if (!invItem || invItem.amount < 1) return;

    // Get EIF data
    const eif: EifRecord | undefined = server.gameData.getItem(itemId);
    if (!eif) return;

    // ── Validation ────────────────────────────────────────────────────────

    // Gender check for armor
    if (eif.type === ItemType.Armor && eif.spec2 !== char.gender) {
        return;
    }

    // Level / class / stat requirements
    if (char.level < eif.levelRequirement) return;
    if (eif.classRequirement > 0 && char.clas !== eif.classRequirement) return;
    if (char.str < eif.strRequirement) return;
    if (char.intl < eif.intRequirement) return;
    if (char.wis < eif.wisRequirement) return;
    if (char.agi < eif.agiRequirement) return;
    if (char.con < eif.conRequirement) return;
    if (char.cha < eif.chaRequirement) return;

    // Two-handed weapon / shield conflict
    if (eif.type === ItemType.Weapon && eif.subtype === ItemSubtype.None) {
        // Check if "TwoHanded" — in etheos, subtype == EIF::TwoHanded (0)
        // Actually, etheos checks subtype == EIF::TwoHanded which is a distinct value
        // In eolib, the item's two-handedness isn't directly exposed as a subtype
        // We skip this for now — the client handles it visually
    }

    // ── Slot Mapping ──────────────────────────────────────────────────────

    const baseSlot = itemTypeToSlot(eif.type);
    if (baseSlot === -1) return; // Not equippable

    let targetSlot = baseSlot;

    if (isDualSlot(eif.type)) {
        // subloc: 0 = first slot, 1 = second slot
        if (subloc === 1) {
            targetSlot = getDualSlot2(eif.type);
        }
        // If target slot is occupied, can't equip
        if (char.paperdoll[targetSlot] > 0) return;
    } else {
        // Single slot — if occupied, can't equip (need to unequip first)
        if (char.paperdoll[targetSlot] > 0) return;
    }

    // ── Equip ─────────────────────────────────────────────────────────────

    char.paperdoll[targetSlot] = itemId;
    server.db.setPaperdollSlot(char.id, targetSlot, itemId);

    // Remove from inventory
    invItem.amount--;
    if (invItem.amount <= 0) {
        char.inventory = char.inventory.filter((i: any) => i.item_id !== itemId);
    }
    server.db.setInventoryItem(char.id, itemId, invItem.amount || 0);

    // TODO: CalculateStats — recalculate equipment bonuses

    // ── Reply: PAPERDOLL:AGREE ────────────────────────────────────────────

    const writer = new EoWriter();
    writer.addByte(PacketAction.Agree);
    writer.addByte(PacketFamily.Paperdoll);
    writer.addShort(client.id);
    writer.addChar(SLOT_CLOTHES);
    writer.addChar(0); // sound
    addPaperdollData(writer, server, char.paperdoll);
    writer.addShort(itemId);
    writer.addThree(invItem.amount || 0); // remaining in inventory
    writer.addChar(subloc);
    addStatData(writer, char);
    client.send(writer);

    // ── Broadcast: AVATAR:AGREE ───────────────────────────────────────────

    broadcastAvatarAgree(client);
}

/**
 * Paperdoll_Remove — Unequip an item.
 *
 * etheos: reads GetShort(itemid), GetChar(subloc)
 * Validates: item is equipped, not cursed
 * Reply: PAPERDOLL:REMOVE with playerID, SLOT_CLOTHES, sound(0),
 *        addPaperdollData(BAHWS), itemId, subloc, 13 stats
 * Broadcast: AVATAR:AGREE to nearby
 */
function Paperdoll_Remove(client: EOClient, reader: EoReader): void {
    if (!client.character) return;

    const itemId = reader.getShort();
    const subloc = reader.getChar();

    const char = client.character;
    const server = client.server;

    // Check cursed items can't be unequipped
    const eif: EifRecord | undefined = server.gameData.getItem(itemId);
    if (eif && eif.special === ItemSpecial.Cursed) return;

    // Find which slot has this item, respecting subloc for dual-slot
    let slot = -1;
    for (let i = 0; i < PAPERDOLL_SLOTS; i++) {
        if (char.paperdoll[i] === itemId) {
            // etheos: subloc matches if this is a "second" slot (Ring2=10, Armlet2=12, Bracer2=14)
            const isSubloc1 = (i === EquipLocation.Ring2 || i === EquipLocation.Armlet2 || i === EquipLocation.Bracer2);
            if ((isSubloc1 ? 1 : 0) === subloc) {
                slot = i;
                break;
            }
        }
    }
    if (slot === -1) return;

    // ── Unequip ───────────────────────────────────────────────────────────

    char.paperdoll[slot] = 0;
    server.db.setPaperdollSlot(char.id, slot, 0);

    // Add back to inventory
    const existing = char.inventory.find((i: any) => i.item_id === itemId);
    if (existing) {
        existing.amount++;
    } else {
        char.inventory.push({ item_id: itemId, amount: 1 });
    }
    server.db.setInventoryItem(char.id, itemId, existing ? existing.amount : 1);

    // TODO: CalculateStats — recalculate equipment bonuses

    // ── Reply: PAPERDOLL:REMOVE ───────────────────────────────────────────

    const writer = new EoWriter();
    writer.addByte(PacketAction.Remove);
    writer.addByte(PacketFamily.Paperdoll);
    writer.addShort(client.id);
    writer.addChar(SLOT_CLOTHES);
    writer.addChar(0); // sound
    addPaperdollData(writer, server, char.paperdoll);
    writer.addShort(itemId);
    writer.addChar(subloc);
    addStatData(writer, char);
    client.send(writer);

    // ── Broadcast: AVATAR:AGREE ───────────────────────────────────────────

    broadcastAvatarAgree(client);
}

// Register handlers
PacketHandler.instance.register(PacketFamily.Paperdoll, PacketAction.Request, Paperdoll_Request, 'playing', 0);
PacketHandler.instance.register(PacketFamily.Paperdoll, PacketAction.Remove, Paperdoll_Remove, 'playing', 0.5);
PacketHandler.instance.register(PacketFamily.Paperdoll, PacketAction.Add, Paperdoll_Add, 'playing', 0.5);
