package com.eocobra.handlers;

import com.eocobra.net.*;
import static com.eocobra.utils.CharacterUtils.*;
import com.eocobra.utils.*;
import dev.cirras.data.*;
import dev.cirras.protocol.*;
import dev.cirras.protocol.net.*;
import dev.cirras.protocol.net.client.*;
import dev.cirras.protocol.net.server.*;
import java.nio.file.*;
import java.util.*;

public final class WarpHandler {
    private WarpHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.WARP, PacketAction.ACCEPT, WarpHandler::accept, "playing", 0);
        h.register(PacketFamily.WARP, PacketAction.TAKE, WarpHandler::take, "playing", 0.15);
    }

    private static void accept(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        WarpAcceptClientPacket.deserialize(reader);
        var chr = client.character;
        Object warpAnimObj = chr.get("warpAnim");
        int anim = warpAnimObj instanceof Number nn ? nn.intValue() : -1;
        if (anim == -1)
            return;
        chr.put("warpAnim", -1);
        int mapId = n(chr, "mapId");
        var mapInst = client.getServer().getMapManager().get(mapId);

        // Build NearbyInfo with all nearby characters, NPCs, and items
        List<CharacterMapInfo> characters = new ArrayList<>();
        // Include self
        characters.add(buildCharacterMapInfo(client, chr, mapId));
        // Include other players on same map
        for (EOClient oc : client.getServer().getClients().values()) {
            if (oc.id == client.id || oc.state != ClientState.PLAYING || oc.character == null)
                continue;
            if (n(oc.character, "mapId") != mapId)
                continue;
            characters.add(buildCharacterMapInfo(oc, oc.character, mapId));
        }

        List<NpcMapInfo> npcs = new ArrayList<>();
        if (mapInst != null) {
            for (var npc : mapInst.getNpcs()) {
                if (!npc.alive)
                    continue;
                npcs.add(new NpcMapInfo()
                        .setIndex(npc.index)
                        .setId(npc.id)
                        .setCoords(new Coords().setX(npc.x).setY(npc.y))
                        .setDirection(Direction.fromInteger(npc.direction)));
            }
        }

        // Build items list (currently empty as we don't track dropped items in
        // WarpAgree)
        List<ItemMapInfo> items = new ArrayList<>();

        var nearbyInfo = new NearbyInfo()
                .setCharacters(characters)
                .setNpcs(npcs)
                .setItems(items);

        // Build WarpAgreeServerPacket
        var warpAgree = new WarpAgreeServerPacket()
                .setWarpType(WarpType.MAP_SWITCH)
                .setNearby(nearbyInfo);
        // Set the MAP_SWITCH type data with mapId and warpEffect
        var mapSwitchData = new WarpAgreeServerPacket.WarpTypeDataMapSwitch()
                .setMapId(mapId)
                .setWarpEffect(WarpEffect.fromInteger(anim));
        warpAgree.setWarpTypeData(mapSwitchData);

        client.sendPacket(warpAgree);
    }

    /** Build a CharacterMapInfo from player state. */
    static CharacterMapInfo buildCharacterMapInfo(EOClient nc, Map<String, Object> c, int mapId) {
        // Equipment: boots, armor, hat, shield, weapon from paperdoll
        int[] pd = (int[]) c.get("paperdoll");
        var equipment = new EquipmentMapInfo()
                .setBoots(pd != null && pd.length > 0 ? pd[0] : 0)
                .setArmor(pd != null && pd.length > 1 ? pd[1] : 0)
                .setHat(pd != null && pd.length > 2 ? pd[2] : 0)
                .setShield(pd != null && pd.length > 3 ? pd[3] : 0)
                .setWeapon(pd != null && pd.length > 4 ? pd[4] : 0);

        // Guild tag must be exactly 3 chars, pad with spaces
        String guildTag = s(c, "guildTag");
        if (guildTag == null || guildTag.isEmpty())
            guildTag = "   ";
        while (guildTag.length() < 3)
            guildTag += " ";
        if (guildTag.length() > 3)
            guildTag = guildTag.substring(0, 3);

        // Determine sitting state
        int sitting = n(c, "sitting");
        SitState sitState = SitState.STAND;
        if (sitting == 1)
            sitState = SitState.CHAIR;
        else if (sitting == 2)
            sitState = SitState.FLOOR;

        return new CharacterMapInfo()
                .setName(s(c, "name"))
                .setPlayerId(nc.id)
                .setMapId(mapId)
                .setCoords(new BigCoords().setX(n(c, "x")).setY(n(c, "y")))
                .setDirection(Direction.fromInteger(n(c, "direction")))
                .setClassId(n(c, "clas"))
                .setGuildTag(guildTag)
                .setLevel(n(c, "level"))
                .setGender(Gender.fromInteger(n(c, "gender")))
                .setHairStyle(n(c, "hairstyle"))
                .setHairColor(n(c, "haircolor"))
                .setSkin(n(c, "race"))
                .setMaxHp(n(c, "maxHp"))
                .setHp(n(c, "hp"))
                .setMaxTp(n(c, "maxTp"))
                .setTp(n(c, "tp"))
                .setEquipment(equipment)
                .setSitState(sitState)
                .setInvisible(c.get("hidden") instanceof Boolean b && b);
    }

    private static void take(EOClient client, EoReader reader) {
        if (client.character == null)
            return;
        WarpTakeClientPacket.deserialize(reader);
        int mapId = n(client.character, "mapId");
        String mapsDir = client.getServer().getConfigLoader().getString("data.mapsDir", "./data/maps");
        byte[] fileData = WelcomeHandler
                .readFileBytes(Path.of(mapsDir, String.format("%05d.emf", mapId)).toAbsolutePath().toString());
        if (fileData == null) {
            Logger.warn("DATA", "Warp_Take: Map file not found for " + mapId);
            return;
        }
        // Init file upload — this uses the INIT packet format which is special
        EoWriter w = new EoWriter();
        w.addByte(PacketAction.INIT.asInteger());
        w.addByte(PacketFamily.INIT.asInteger());
        w.addChar(3);
        for (byte b : fileData)
            w.addByte(b & 0xFF);
        client.send(w);
        Logger.dim("DATA", "Sent MAP file (" + fileData.length + " bytes) for warp to map " + mapId);
    }

}
