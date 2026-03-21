package com.eocobra.net;

import com.eocobra.commands.AdminCommands;
import com.eocobra.db.Database;
import com.eocobra.game.*;
import com.eocobra.handlers.*;
import com.eocobra.utils.Logger;
import dev.cirras.data.EoWriter;
import com.google.gson.JsonObject;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.channels.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * Main TCP game server.
 * Manages client connections, main tick loop, pinging, and action queue
 * dispatch.
 */
public class EOServer {
    private final JsonObject config;
    private final PacketHandler handler;
    private final Database db;
    private final GameData gameData;
    private final MapManager mapManager;
    private final ConfigLoader configLoader;
    private final NpcAI npcAI;
    private final AdminCommands adminCommands;
    private final ConcurrentHashMap<Integer, EOClient> clients = new ConcurrentHashMap<>();
    private final long startTime = System.currentTimeMillis();
    private ServerSocketChannel serverChannel;
    private Selector selector;
    private volatile int nextClientId = 1;
    private ScheduledExecutorService scheduler;
    private volatile boolean running = false;

    // Connection tracking
    private final Map<String, Integer> connectionsByIP = new ConcurrentHashMap<>();
    private final Map<String, Long> lastConnectionTime = new ConcurrentHashMap<>();

    public EOServer(JsonObject config) {
        this.config = config;
        this.handler = PacketHandler.instance();
        String dbPath = config.getAsJsonObject("database").get("path").getAsString();
        this.db = new Database(Path.of(dbPath).toAbsolutePath().toString());
        String pubDir = config.getAsJsonObject("data").get("pubDir").getAsString();
        String mapsDir = config.getAsJsonObject("data").get("mapsDir").getAsString();
        this.gameData = new GameData(Path.of(pubDir).toAbsolutePath().toString(),
                Path.of(mapsDir).toAbsolutePath().toString());
        this.mapManager = new MapManager(gameData);
        this.configLoader = new ConfigLoader(Path.of("config").toAbsolutePath().toString());
        this.npcAI = new NpcAI(this);
        this.adminCommands = new AdminCommands(this);

        // Register all handlers
        registerAllHandlers();
    }

    private void registerAllHandlers() {
        InitHandler.register(handler);
        ConnectionHandler.register(handler);
        AccountHandler.register(handler);
        LoginHandler.register(handler);
        WelcomeHandler.register(handler);
        CharacterHandler.register(handler);
        WalkHandler.register(handler);
        TalkHandler.register(handler);
        FaceHandler.register(handler);
        AttackHandler.register(handler);
        ItemHandler.register(handler);
        PaperdollHandler.register(handler);
        ShopHandler.register(handler);
        WarpHandler.register(handler);
        TradeHandler.register(handler);
        SpellHandler.register(handler);
        StatSkillHandler.register(handler);
        SitHandler.register(handler);
        PartyHandler.register(handler);
        GuildHandler.register(handler);
        DoorHandler.register(handler);
        EmoteHandler.register(handler);
        RefreshHandler.register(handler);
        BankHandler.register(handler);
        ChestHandler.register(handler);
        LockerHandler.register(handler);
        BookHandler.register(handler);
        ChairHandler.register(handler);
        GlobalHandler.register(handler);
        MessageHandler.register(handler);
        PlayersHandler.register(handler);
        BarberHandler.register(handler);
        CitizenHandler.register(handler);
        JukeboxHandler.register(handler);
        BoardHandler.register(handler);
        QuestHandler.register(handler);
        MarriageHandler.register(handler);
        PriestHandler.register(handler);
        AdminInteractHandler.register(handler);
        InternalHandler.register(handler);
    }

    public void start() {
        gameData.loadPubFiles();
        configLoader.loadAll();

        // Preload default map
        JsonObject charConfig = config.getAsJsonObject("character");
        int defaultMap = charConfig != null && charConfig.has("defaultMap") ? charConfig.get("defaultMap").getAsInt()
                : 192;
        MapInstance defMap = mapManager.get(defaultMap);
        if (defMap != null) {
            for (var npc : defMap.getNpcs()) {
                var enfData = gameData.getNpc(npc.id);
                if (enfData != null) {
                    npc.hp = enfData.getHp();
                    npc.maxHp = enfData.getHp();
                }
            }
        }

        // Count map files
        String mapsPath = config.getAsJsonObject("data").get("mapsDir").getAsString();
        int mapCount = 0;
        try {
            mapCount = (int) Files.list(Path.of(mapsPath).toAbsolutePath())
                    .filter(p -> p.toString().endsWith(".emf")).count();
        } catch (IOException ignored) {
        }

        // Startup display
        Logger.startupSection("PUB FILES", new String[][] {
                { "Items (EIF)", String.valueOf(gameData.getEifCount()) },
                { "NPCs (ENF)", String.valueOf(gameData.getEnfCount()) },
                { "Spells (ESF)", String.valueOf(gameData.getEsfCount()) },
                { "Classes (ECF)", String.valueOf(gameData.getEcfCount()) },
        });
        Logger.startupSection("GAME DATA", new String[][] {
                { "Maps", String.valueOf(mapCount) },
                { "Shops", String.valueOf(configLoader.getShops().size()) },
                { "Drop Tables", String.valueOf(configLoader.getDrops().size()) },
                { "Skill Masters", String.valueOf(configLoader.getSkills().size()) },
                { "Spawn Points", String.valueOf(configLoader.getSpawnPoints().size()) },
                { "NPC Speech", String.valueOf(configLoader.getSpeech().size()) },
        });
        Logger.startupSection("DATABASE", new String[][] {
                { "Accounts", String.valueOf(db.countAccounts()) },
                { "Characters", String.valueOf(db.countCharacters()) },
                { "Guilds", String.valueOf(db.countGuilds()) },
        });

        // Start TCP server
        JsonObject serverConfig = config.getAsJsonObject("server");
        String host = serverConfig.get("host").getAsString();
        int port = serverConfig.get("port").getAsInt();
        JsonObject rates = config.getAsJsonObject("rates");
        int tickRate = rates.get("tickRate").getAsInt();
        int pingRate = rates.get("pingRate").getAsInt();
        int hangupDelay = rates.get("hangupDelay").getAsInt();

        try {
            selector = Selector.open();
            serverChannel = ServerSocketChannel.open();
            serverChannel.configureBlocking(false);
            serverChannel.bind(new InetSocketAddress(host, port));
            serverChannel.register(selector, SelectionKey.OP_ACCEPT);
        } catch (IOException e) {
            Logger.error("NET", "Failed to bind " + host + ":" + port + " — " + e.getMessage());
            return;
        }

        Logger.ready(host, port, tickRate, pingRate);
        running = true;

        // Schedule tick and ping
        scheduler = Executors.newScheduledThreadPool(2);
        scheduler.scheduleAtFixedRate(this::tick, tickRate, tickRate, TimeUnit.MILLISECONDS);
        scheduler.scheduleAtFixedRate(this::pingAll, pingRate, pingRate, TimeUnit.MILLISECONDS);

        // NIO selector loop in main thread
        JsonObject limits = config.getAsJsonObject("limits");
        int ipReconnectLimit = limits.get("ipReconnectLimit").getAsInt();
        int maxConnsPerIP = limits.get("maxConnectionsPerIP").getAsInt();

        while (running) {
            try {
                selector.select(100);
                Iterator<SelectionKey> it = selector.selectedKeys().iterator();
                while (it.hasNext()) {
                    SelectionKey key = it.next();
                    it.remove();
                    if (!key.isValid())
                        continue;
                    if (key.isAcceptable()) {
                        onAccept(ipReconnectLimit, maxConnsPerIP, hangupDelay);
                    } else if (key.isReadable()) {
                        EOClient client = (EOClient) key.attachment();
                        if (client != null) {
                            client.onDataAvailable();
                            if (!client.isOpen()) {
                                key.cancel();
                                onDisconnect(client);
                            }
                        }
                    }
                }
            } catch (IOException e) {
                if (running)
                    Logger.error("NET", "Selector error: " + e.getMessage());
            }
        }
    }

    private void onAccept(int ipReconnectLimit, int maxConnsPerIP, int hangupDelay) {
        try {
            SocketChannel clientSocket = serverChannel.accept();
            if (clientSocket == null)
                return;
            clientSocket.configureBlocking(false);

            String remoteAddr = clientSocket.getRemoteAddress().toString();
            long now = System.currentTimeMillis();

            // Reconnect throttle
            Long lastTime = lastConnectionTime.get(remoteAddr);
            if (lastTime != null && now - lastTime < ipReconnectLimit) {
                Logger.warn("NET", "Rejected (reconnect too fast): " + remoteAddr);
                clientSocket.close();
                return;
            }
            lastConnectionTime.put(remoteAddr, now);

            int ipCount = connectionsByIP.getOrDefault(remoteAddr, 0);
            if (ipCount >= maxConnsPerIP) {
                Logger.warn("NET", "Rejected (too many connections): " + remoteAddr);
                clientSocket.close();
                return;
            }
            connectionsByIP.put(remoteAddr, ipCount + 1);

            int clientId = nextClientId++;
            EOClient client = new EOClient(clientId, clientSocket, this);
            clients.put(clientId, client);
            clientSocket.register(selector, SelectionKey.OP_READ, client);
            Logger.dim("NET", "Client #" + clientId + " connected from " + remoteAddr);

            // Timeout for uninitialized clients
            scheduler.schedule(() -> {
                if (client.state == ClientState.UNINITIALIZED) {
                    Logger.dim("NET", "Client #" + clientId + " timed out (uninitialized)");
                    client.close();
                }
            }, hangupDelay, TimeUnit.MILLISECONDS);
        } catch (IOException e) {
            Logger.error("NET", "Accept error: " + e.getMessage());
        }
    }

    private void onDisconnect(EOClient client) {
        clients.remove(client.id);
        String remoteAddr = client.remoteAddress;
        connectionsByIP.merge(remoteAddr, -1, Integer::sum);
        if (connectionsByIP.getOrDefault(remoteAddr, 0) <= 0) {
            connectionsByIP.remove(remoteAddr);
        }

        if (client.state == ClientState.PLAYING && client.character != null) {
            saveCharacter(client);
            // Announce departure
            for (EOClient other : clients.values()) {
                if (other.state != ClientState.PLAYING)
                    continue;
                if (other.character == null)
                    continue;
                Object otherMapId = other.character.get("mapId");
                Object clientMapId = client.character.get("mapId");
                if (!Objects.equals(otherMapId, clientMapId))
                    continue;
                EoWriter writer = new EoWriter();
                writer.addByte(0x04); // PacketAction.Remove
                writer.addByte(0x11); // PacketFamily.Players
                writer.addShort(client.id);
                other.send(writer);
            }
        }
        Logger.dim("NET", "Client #" + client.id + " disconnected");
    }

    public void saveCharacter(EOClient client) {
        Map<String, Object> c = client.character;
        if (c == null)
            return;
        db.saveCharacter(c);
        Logger.dim("SERVER", "Saved character: " + c.get("name"));
    }

    public void shutdown() {
        running = false;
        int savedCount = 0;
        for (EOClient client : clients.values()) {
            if (client.state == ClientState.PLAYING) {
                saveCharacter(client);
                savedCount++;
            }
            client.close();
        }
        db.close();
        if (scheduler != null)
            scheduler.shutdownNow();
        try {
            if (selector != null)
                selector.close();
            if (serverChannel != null)
                serverChannel.close();
        } catch (IOException ignored) {
        }
        Logger.shutdownBanner(savedCount);
        System.exit(0);
    }

    private void tick() {
        for (EOClient client : clients.values()) {
            client.pumpActionQueue();
        }
        npcAI.tick();
    }

    private void pingAll() {
        for (EOClient client : clients.values()) {
            if (client.state.ordinal() >= ClientState.INITIALIZED.ordinal()) {
                client.ping();
            }
        }
    }

    public int countByHDID(int hdid, String remoteAddr) {
        int count = 0;
        for (EOClient c : clients.values()) {
            if (c.hdid == hdid && c.remoteAddress.equals(remoteAddr))
                count++;
        }
        return count;
    }

    // Getters
    public JsonObject getConfig() {
        return config;
    }

    public PacketHandler getHandler() {
        return handler;
    }

    public Database getDb() {
        return db;
    }

    public GameData getGameData() {
        return gameData;
    }

    public MapManager getMapManager() {
        return mapManager;
    }

    public ConfigLoader getConfigLoader() {
        return configLoader;
    }

    public NpcAI getNpcAI() {
        return npcAI;
    }

    public AdminCommands getAdminCommands() {
        return adminCommands;
    }

    public ConcurrentHashMap<Integer, EOClient> getClients() {
        return clients;
    }

    public long getStartTime() {
        return startTime;
    }
}
