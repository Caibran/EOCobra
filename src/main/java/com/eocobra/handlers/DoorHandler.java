package com.eocobra.handlers;

import com.eocobra.net.*;
import static com.eocobra.utils.CharacterUtils.*;
import dev.cirras.data.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import java.util.*;

public final class DoorHandler {
    private DoorHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.DOOR, PacketAction.OPEN, DoorHandler::open, "playing", 0);
    }

    @SuppressWarnings("unchecked")
    private static void open(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = DoorOpenClientPacket.deserialize(reader);
        var chr = client.character;
        var mapInst = client.getServer().getMapManager().get(n(chr, "mapId"));
        if (mapInst == null)
            return;
        int doorX = packet.getCoords().getX();
        int doorY = packet.getCoords().getY();
        var warp = mapInst.getWarp(doorX, doorY);
        if (warp == null || warp.door() == 0)
            return;

        // Bug 4: Check if the player has the required key item
        if (warp.door() > 1) { // door value 1 = unlocked door, >1 = key item ID
            var inventory = (List<Map<String, Object>>) chr.get("inventory");
            boolean hasKey = false;
            if (inventory != null) {
                for (var item : inventory) {
                    if (n(item, "item_id") == warp.door()) {
                        hasKey = true;
                        break;
                    }
                }
            }
            if (!hasKey) {
                EoWriter msg = new EoWriter();
                msg.addByte(PacketAction.SERVER.asInteger());
                msg.addByte(PacketFamily.TALK.asInteger());
                msg.addString("You need a key to open this door.");
                client.send(msg);
                return;
            }
        }

        // Bug 6: Record the door as open
        mapInst.openDoor(doorX, doorY);

        // Broadcast the door open animation to all players on the map
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "mapId") != n(chr, "mapId"))
                continue;
            EoWriter w = new EoWriter();
            w.addByte(PacketAction.OPEN.asInteger());
            w.addByte(PacketFamily.DOOR.asInteger());
            w.addChar(doorX);
            w.addChar(doorY);
            oc.send(w);
        }
    }

}
