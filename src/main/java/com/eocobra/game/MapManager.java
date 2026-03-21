package com.eocobra.game;

import java.util.*;

/**
 * Manages all loaded maps in the game world.
 */
public class MapManager {
    private final Map<Integer, MapInstance> maps = new HashMap<>();
    private final GameData gameData;

    public MapManager(GameData gameData) {
        this.gameData = gameData;
    }

    public MapInstance get(int mapId) {
        if (maps.containsKey(mapId))
            return maps.get(mapId);
        var emf = gameData.loadMap(mapId);
        if (emf == null)
            return null;
        MapInstance instance = new MapInstance(mapId, emf);
        for (var npc : instance.getNpcs()) {
            var enfData = gameData.getNpc(npc.id);
            if (enfData != null) {
                npc.hp = enfData.getHp();
                npc.maxHp = enfData.getHp();
            } else {
                npc.hp = 10;
                npc.maxHp = 10;
            }
        }
        maps.put(mapId, instance);
        return instance;
    }

    public int preload(int start, int end) {
        int count = 0;
        for (int i = start; i <= end; i++) {
            if (get(i) != null)
                count++;
        }
        return count;
    }

    public List<MapInstance> getLoadedMaps() {
        return new ArrayList<>(maps.values());
    }
}
