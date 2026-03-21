package com.eocobra.handlers;

import com.eocobra.net.*;
import com.eocobra.utils.*;
import dev.cirras.data.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import java.util.*;

public final class AttackHandler {
    private AttackHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.ATTACK, PacketAction.USE, AttackHandler::use, "playing", 0.5);
    }

    @SuppressWarnings("unchecked")
    private static void use(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        var packet = AttackUseClientPacket.deserialize(reader);
        int direction = packet.getDirection().asInteger();
        int timestamp = packet.getTimestamp();
        var chr = client.character;
        if (n(chr, "sitting") != 0 || direction > 3)
            return;
        chr.put("direction", direction);
        int[] tp = WalkHandler.targetPos(n(chr, "x"), n(chr, "y"), direction);
        // Broadcast attack animation
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "mapId") != n(chr, "mapId"))
                continue;
            EoWriter aw = new EoWriter();
            aw.addByte(PacketAction.PLAYER.asInteger());
            aw.addByte(PacketFamily.ATTACK.asInteger());
            aw.addShort(client.id);
            aw.addChar(direction);
            oc.send(aw);
        }
        // Check NPC at target
        var mapInst = client.getServer().getMapManager().get(n(chr, "mapId"));
        if (mapInst == null)
            return;
        for (var npc : mapInst.getNpcs()) {
            if (!npc.alive || npc.x != tp[0] || npc.y != tp[1])
                continue;
            var enfData = client.getServer().getGameData().getNpc(npc.id);
            if (enfData == null)
                break;
            int baseDam = HashUtil.randInt(n(chr, "mindam"), n(chr, "maxdam"));
            int defense = enfData.getArmor();
            int damage = Math.max(1, baseDam - defense / 2);
            int limitDamage = Math.min(damage, npc.hp);
            npc.hp -= limitDamage;
            if (npc.hp <= 0) {
                client.getServer().getNpcAI().killNpc(mapInst, npc, client, limitDamage);
            } else {
                int hpPercent = Math.max(0,
                        Math.min(100, npc.maxHp > 0 ? Math.round((float) npc.hp * 100 / npc.maxHp) : 0));
                for (EOClient oc : client.getServer().getClients().values()) {
                    if (oc.state != ClientState.PLAYING || oc.character == null)
                        continue;
                    if (n(oc.character, "mapId") != n(chr, "mapId"))
                        continue;
                    EoWriter w = new EoWriter();
                    w.addByte(PacketAction.REPLY.asInteger());
                    w.addByte(PacketFamily.NPC.asInteger());
                    w.addShort(client.id);
                    w.addChar(direction);
                    w.addShort(npc.index);
                    w.addThree(damage);
                    w.addShort(hpPercent);
                    w.addChar(1);
                    oc.send(w);
                }
            }
            break;
        }
    }

    static int n(Map<String, Object> m, String k) {
        Object v = m.get(k);
        return v instanceof Number nn ? nn.intValue() : 0;
    }
}
