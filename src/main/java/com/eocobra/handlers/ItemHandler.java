package com.eocobra.handlers;

import com.eocobra.net.*;
import com.eocobra.utils.*;
import dev.cirras.data.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import java.util.*;

public final class ItemHandler {
    private ItemHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.ITEM, PacketAction.USE, ItemHandler::use, "playing", 0.5);
        h.register(PacketFamily.ITEM, PacketAction.DROP, ItemHandler::drop, "playing", 0.5);
        h.register(PacketFamily.ITEM, PacketAction.JUNK, ItemHandler::junk, "playing", 0.5);
        h.register(PacketFamily.ITEM, PacketAction.GET, ItemHandler::get, "playing", 0.5);
    }

    private static void use(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = ItemUseClientPacket.deserialize(reader);
        Logger.dim("WORLD", s(client.character, "name") + " used item " + packet.getItemId());
    }

    @SuppressWarnings("unchecked")
    private static void drop(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = ItemDropClientPacket.deserialize(reader);
        int itemId = packet.getItem().getId();
        int amount = packet.getItem().getAmount();
        var chr = client.character;
        var inventory = (List<Map<String, Object>>) chr.get("inventory");
        if (inventory == null)
            return;
        Map<String, Object> invItem = null;
        for (var item : inventory)
            if (n(item, "item_id") == itemId) {
                invItem = item;
                break;
            }
        if (invItem == null || n(invItem, "amount") < amount || amount <= 0)
            return;
        int dropAmount = Math.min(amount, n(invItem, "amount"));
        int x, y;
        var coords = packet.getCoords();
        if (coords == null || (coords.getX() == 255 && coords.getY() == 255)) {
            x = n(chr, "x");
            y = n(chr, "y");
        } else {
            x = coords.getX();
            y = coords.getY();
        }
        invItem.put("amount", n(invItem, "amount") - dropAmount);
        if (n(invItem, "amount") <= 0)
            inventory.removeIf(i -> n(i, "item_id") == itemId);
        client.getServer().getDb().setInventoryItem(l(chr, "id"), itemId, n(invItem, "amount"));
        var map = client.getServer().getMapManager().get(n(chr, "mapId"));
        int uid = map != null ? map.addGroundItem(itemId, dropAmount, x, y, client.id) : 0;
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.DROP.asInteger());
        w.addByte(PacketFamily.ITEM.asInteger());
        w.addShort(itemId);
        w.addThree(dropAmount);
        w.addInt(n(invItem, "amount"));
        w.addShort(uid);
        w.addChar(x);
        w.addChar(y);
        w.addChar(n(chr, "weight"));
        w.addChar(n(chr, "maxWeight"));
        client.send(w);
    }

    @SuppressWarnings("unchecked")
    private static void junk(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = ItemJunkClientPacket.deserialize(reader);
        int itemId = packet.getItem().getId();
        int amount = packet.getItem().getAmount();
        if (amount <= 0)
            return;
        var chr = client.character;
        var inventory = (List<Map<String, Object>>) chr.get("inventory");
        if (inventory == null)
            return;
        Map<String, Object> invItem = null;
        for (var item : inventory)
            if (n(item, "item_id") == itemId) {
                invItem = item;
                break;
            }
        if (invItem == null || n(invItem, "amount") < amount)
            return;
        int junkAmount = Math.min(amount, n(invItem, "amount"));
        invItem.put("amount", n(invItem, "amount") - junkAmount);
        if (n(invItem, "amount") <= 0)
            inventory.removeIf(i -> n(i, "item_id") == itemId);
        client.getServer().getDb().setInventoryItem(l(chr, "id"), itemId, n(invItem, "amount"));
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.JUNK.asInteger());
        w.addByte(PacketFamily.ITEM.asInteger());
        w.addShort(itemId);
        w.addThree(junkAmount);
        w.addInt(n(invItem, "amount"));
        w.addChar(n(chr, "weight"));
        w.addChar(n(chr, "maxWeight"));
        client.send(w);
    }

    @SuppressWarnings("unchecked")
    private static void get(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = ItemGetClientPacket.deserialize(reader);
        int uid = packet.getItemIndex();
        var chr = client.character;
        var map = client.getServer().getMapManager().get(n(chr, "mapId"));
        if (map == null)
            return;
        var item = map.getGroundItemByUid(uid);
        if (item == null)
            return;
        int distance = Math.abs(item.x() - n(chr, "x")) + Math.abs(item.y() - n(chr, "y"));
        if (distance > 2)
            return;
        var inventory = (List<Map<String, Object>>) chr.get("inventory");
        if (inventory == null) {
            inventory = new ArrayList<>();
            chr.put("inventory", inventory);
        }
        Map<String, Object> existing = null;
        for (var inv : inventory)
            if (n(inv, "item_id") == item.itemId()) {
                existing = inv;
                break;
            }
        if (existing != null) {
            existing.put("amount", n(existing, "amount") + item.amount());
        } else {
            var newItem = new HashMap<String, Object>();
            newItem.put("item_id", item.itemId());
            newItem.put("amount", item.amount());
            inventory.add(newItem);
        }
        int totalAmount = existing != null ? n(existing, "amount") : item.amount();
        client.getServer().getDb().setInventoryItem(l(chr, "id"), item.itemId(), totalAmount);
        map.removeGroundItem(uid);
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.GET.asInteger());
        w.addByte(PacketFamily.ITEM.asInteger());
        w.addShort(uid);
        w.addShort(item.itemId());
        w.addThree(item.amount());
        w.addChar(n(chr, "weight"));
        w.addChar(n(chr, "maxWeight"));
        client.send(w);
    }

    static int n(Map<String, Object> m, String k) {
        Object v = m.get(k);
        return v instanceof Number nn ? nn.intValue() : 0;
    }

    static long l(Map<String, Object> m, String k) {
        Object v = m.get(k);
        return v instanceof Number nn ? nn.longValue() : 0;
    }

    static String s(Map<String, Object> m, String k) {
        Object v = m.get(k);
        return v != null ? v.toString() : "";
    }
}
