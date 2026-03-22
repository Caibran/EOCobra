package com.eocobra.game;

import com.eocobra.net.ClientState;
import com.eocobra.net.EOClient;
import dev.cirras.protocol.map.MapTileSpec;
import dev.cirras.protocol.map.Emf;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Manages a single loaded map — collision, warps, NPCs, ground items, and
 * players.
 */
public class MapInstance {
    public final int id;
    public final Emf emf;
    public final int width;
    public final int height;

    private final Map<String, MapTileSpec> tileSpecs = new HashMap<>();
    private final Map<String, WarpData> warps = new HashMap<>();
    private final List<NpcInstance> npcs = new ArrayList<>();
    private final List<GroundItem> groundItems = Collections.synchronizedList(new ArrayList<>());
    private final AtomicInteger nextItemUid = new AtomicInteger(1);
    private final Map<String, List<ChestItem>> chests = new HashMap<>();

    private static final Set<MapTileSpec> WALK_BLOCKED = Set.of(
            MapTileSpec.WALL, MapTileSpec.CHEST, MapTileSpec.BANK_VAULT,
            MapTileSpec.EDGE, MapTileSpec.BOARD1, MapTileSpec.BOARD2, MapTileSpec.BOARD3,
            MapTileSpec.BOARD4, MapTileSpec.BOARD5, MapTileSpec.BOARD6, MapTileSpec.BOARD7,
            MapTileSpec.BOARD8, MapTileSpec.JUKEBOX);

    /** NPC_BOUNDARY blocks NPCs but NOT players. */
    private static final Set<MapTileSpec> NPC_WALK_BLOCKED = Stream
            .concat(WALK_BLOCKED.stream(), Stream.of(MapTileSpec.NPC_BOUNDARY))
            .collect(Collectors.toUnmodifiableSet());

    private static final Set<MapTileSpec> CHAIR_TILES = Set.of(
            MapTileSpec.CHAIR_DOWN, MapTileSpec.CHAIR_LEFT, MapTileSpec.CHAIR_RIGHT, MapTileSpec.CHAIR_UP,
            MapTileSpec.CHAIR_DOWN_RIGHT, MapTileSpec.CHAIR_UP_LEFT, MapTileSpec.CHAIR_ALL);

    /**
     * Tracks which doors are currently open, keyed by "x,y" with open timestamp.
     */
    private final Map<String, Long> openDoors = new ConcurrentHashMap<>();
    private static final long DOOR_OPEN_DURATION_MS = 5000;

    public record WarpData(int x, int y, int destMap, int destX, int destY, int levelRequired, int door) {
    }

    public record GroundItem(int uid, int itemId, int amount, int x, int y, int droppedBy, long droppedAt,
            boolean isProtected) {
    }

    public record ChestItem(int itemId, int amount) {
    }

    public MapInstance(int id, Emf emf) {
        this.id = id;
        this.emf = emf;
        this.width = emf.getWidth() + 1;
        this.height = emf.getHeight() + 1;
        buildTileGrid();
        buildWarpGrid();
        spawnNpcs();
    }

    private void buildTileGrid() {
        for (var row : emf.getTileSpecRows()) {
            for (var tile : row.getTiles()) {
                tileSpecs.put(tile.getX() + "," + row.getY(), tile.getTileSpec());
            }
        }
    }

    public MapTileSpec getTileSpec(int x, int y) {
        return tileSpecs.get(x + "," + y);
    }

    public boolean isWalkable(int x, int y) {
        if (x < 0 || y < 0 || x >= width || y >= height)
            return false;
        MapTileSpec spec = getTileSpec(x, y);
        if (spec == null)
            return true;
        return !WALK_BLOCKED.contains(spec);
    }

    /** NPCs are also blocked by NPC_BOUNDARY tiles. */
    public boolean isNpcWalkable(int x, int y) {
        if (x < 0 || y < 0 || x >= width || y >= height)
            return false;
        MapTileSpec spec = getTileSpec(x, y);
        if (spec == null)
            return true;
        return !NPC_WALK_BLOCKED.contains(spec);
    }

    public boolean isOccupiedByPlayer(int x, int y, int excludeClientId, ConcurrentHashMap<Integer, EOClient> clients) {
        for (EOClient c : clients.values()) {
            if (c.id == excludeClientId)
                continue;
            if (c.state != ClientState.PLAYING)
                continue;
            if (c.character == null)
                continue;
            int mapId = c.character.get("mapId") instanceof Number n ? n.intValue() : -1;
            if (mapId != this.id)
                continue;
            int cx = c.character.get("x") instanceof Number n ? n.intValue() : -1;
            int cy = c.character.get("y") instanceof Number n ? n.intValue() : -1;
            if (cx == x && cy == y)
                return true;
        }
        return false;
    }

    public boolean isOccupiedByNpc(int x, int y) {
        return npcs.stream().anyMatch(n -> n.alive && n.x == x && n.y == y);
    }

    public boolean canWalk(int x, int y, int clientId, ConcurrentHashMap<Integer, EOClient> clients) {
        return isWalkable(x, y) && !isOccupiedByPlayer(x, y, clientId, clients) && !isOccupiedByNpc(x, y);
    }

    public boolean isChair(int x, int y) {
        MapTileSpec spec = getTileSpec(x, y);
        return spec != null && CHAIR_TILES.contains(spec);
    }

    /**
     * Returns the sit direction for a chair tile, or -1 if not a chair.
     * 0=down, 1=left, 2=up, 3=right
     */
    public int getChairDirection(int x, int y) {
        MapTileSpec spec = getTileSpec(x, y);
        if (spec == null)
            return -1;
        if (spec.equals(MapTileSpec.CHAIR_DOWN) || spec.equals(MapTileSpec.CHAIR_DOWN_RIGHT)
                || spec.equals(MapTileSpec.CHAIR_ALL))
            return 0;
        if (spec.equals(MapTileSpec.CHAIR_LEFT) || spec.equals(MapTileSpec.CHAIR_UP_LEFT))
            return 1;
        if (spec.equals(MapTileSpec.CHAIR_UP))
            return 2;
        if (spec.equals(MapTileSpec.CHAIR_RIGHT))
            return 3;
        return -1;
    }

    public MapTileSpec isSpike(int x, int y) {
        MapTileSpec spec = getTileSpec(x, y);
        if (spec == MapTileSpec.SPIKES || spec == MapTileSpec.HIDDEN_SPIKES || spec == MapTileSpec.TIMED_SPIKES)
            return spec;
        return null;
    }

    // --- Door state tracking ---

    /** Mark a door at (x,y) as open. */
    public void openDoor(int x, int y) {
        openDoors.put(x + "," + y, System.currentTimeMillis());
    }

    /** Check if a door at (x,y) has been opened within the timeout window. */
    public boolean isDoorOpen(int x, int y) {
        Long openedAt = openDoors.get(x + "," + y);
        if (openedAt == null)
            return false;
        if (System.currentTimeMillis() - openedAt > DOOR_OPEN_DURATION_MS) {
            openDoors.remove(x + "," + y);
            return false;
        }
        return true;
    }

    private void buildWarpGrid() {
        for (var row : emf.getWarpRows()) {
            for (var tile : row.getTiles()) {
                var w = tile.getWarp();
                warps.put(tile.getX() + "," + row.getY(), new WarpData(
                        tile.getX(), row.getY(), w.getDestinationMap(),
                        w.getDestinationCoords().getX(), w.getDestinationCoords().getY(),
                        w.getLevelRequired(), w.getDoor()));
            }
        }
    }

    public WarpData getWarp(int x, int y) {
        return warps.get(x + "," + y);
    }

    private void spawnNpcs() {
        int index = 0;
        for (var npc : emf.getNpcs()) {
            for (int i = 0; i < npc.getAmount(); i++) {
                npcs.add(new NpcInstance(index++, npc.getId(), npc.getCoords().getX(), npc.getCoords().getY(),
                        npc.getSpawnType(), npc.getSpawnTime()));
            }
        }
    }

    public List<NpcInstance> getNpcs() {
        return npcs;
    }

    // Ground items
    public int addGroundItem(int itemId, int amount, int x, int y, int droppedBy) {
        int uid = nextItemUid.getAndIncrement();
        groundItems
                .add(new GroundItem(uid, itemId, amount, x, y, droppedBy, System.currentTimeMillis(), droppedBy > 0));
        return uid;
    }

    public GroundItem removeGroundItem(int uid) {
        synchronized (groundItems) {
            var it = groundItems.iterator();
            while (it.hasNext()) {
                var item = it.next();
                if (item.uid == uid) {
                    it.remove();
                    return item;
                }
            }
        }
        return null;
    }

    public GroundItem getGroundItemAt(int x, int y) {
        synchronized (groundItems) {
            for (var item : groundItems)
                if (item.x == x && item.y == y)
                    return item;
        }
        return null;
    }

    public GroundItem getGroundItemByUid(int uid) {
        synchronized (groundItems) {
            for (var item : groundItems)
                if (item.uid == uid)
                    return item;
        }
        return null;
    }

    // Chests
    public boolean isChestTile(int x, int y) {
        return getTileSpec(x, y) == MapTileSpec.CHEST;
    }

    public List<ChestItem> getChestAt(int x, int y) {
        return chests.computeIfAbsent(x + "," + y, k -> new ArrayList<>());
    }

    public void addChestItem(int x, int y, int itemId, int amount) {
        var items = getChestAt(x, y);
        for (var item : items) {
            if (item.itemId == itemId) {
                items.remove(item);
                items.add(new ChestItem(itemId, item.amount + amount));
                return;
            }
        }
        items.add(new ChestItem(itemId, amount));
    }

    public ChestItem takeChestItem(int x, int y, int itemId) {
        var items = getChestAt(x, y);
        var it = items.iterator();
        while (it.hasNext()) {
            var item = it.next();
            if (item.itemId == itemId) {
                it.remove();
                return item;
            }
        }
        return null;
    }

    /**
     * NPC instance on a map.
     */
    public static class NpcInstance {
        public final int index;
        public final int id;
        public int x, y, direction;
        public int hp, maxHp;
        public boolean alive = true;
        public final int spawnX, spawnY;
        public final int spawnType;
        public final int respawnTime;
        public int respawnCounter = 0;
        public long lastAct = 0;

        public NpcInstance(int index, int id, int spawnX, int spawnY, int spawnType, int respawnTime) {
            this.index = index;
            this.id = id;
            this.x = spawnX;
            this.y = spawnY;
            this.spawnX = spawnX;
            this.spawnY = spawnY;
            this.spawnType = spawnType;
            this.respawnTime = respawnTime;
        }
    }
}
