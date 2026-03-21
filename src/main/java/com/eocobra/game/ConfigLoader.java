package com.eocobra.game;

import com.eocobra.utils.Logger;
import com.google.gson.*;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;

/**
 * Loads all game JSON config files.
 *
 * Config layout (6 files):
 * config.json — server, version, database, data paths, timestamps
 * balance.json — rates, limits, formulas
 * npcs.json — npc behavior, drops, shops, skills, speech
 * rules.json — admin commands, pk, arenas
 * world.json — guilds, boards, home/spawns, misc, extra
 * lang.json — language / i18n strings
 */
public class ConfigLoader {
    private final Map<Integer, Map<String, Object>> shops = new HashMap<>();
    private final Map<Integer, List<Map<String, Object>>> drops = new HashMap<>();
    private final Map<Integer, Map<String, Object>> skills = new HashMap<>();
    private final Map<String, Map<String, Object>> spawnPoints = new HashMap<>();
    private final Map<Integer, String> levelTiers = new HashMap<>();
    private final Map<Integer, Map<String, Object>> speech = new HashMap<>();

    private Map<String, Object> formulas;
    private Map<String, Object> admin;
    private Map<String, Object> rates;
    private Map<String, Object> limits;
    private Map<String, Object> npcConfig;
    private Map<String, Object> pk;
    private Map<String, Object> guilds;
    private Map<String, Object> boards;
    private Map<String, Object> misc;
    private Map<String, Object> extra;
    private Map<String, Object> arenas;
    private Map<String, Object> lang;
    private final String configDir;
    private final Gson gson = new Gson();

    public ConfigLoader(String configDir) {
        this.configDir = configDir;
        initDefaults();
    }

    @SuppressWarnings("unchecked")
    private void initDefaults() {
        formulas = new HashMap<>(Map.of("formulas", Map.of(), "classStatBonus", Map.of(),
                "expFormula", "level * level * 100", "expLoss", 0.05, "spikeDamagePercent", 0.10,
                "criticalMultiplier", 1.5, "hitRateMin", 0.2, "hitRateMax", 0.8));
        admin = new HashMap<>(Map.of("firstCharacterAdmin", true, "commands", Map.of(), "privileges", Map.of()));
        rates = new HashMap<>();
        rates.put("expRate", 1.0);
        rates.put("dropRate", 1.0);
        rates.put("mobRate", 1.0);
        rates.put("statPerLevel", 3);
        rates.put("skillPerLevel", 3);
        rates.put("recoverSpeed", 90);
        rates.put("npcRecoverSpeed", 105);
        limits = new HashMap<>();
        limits.put("maxBankGold", 2000000000);
        limits.put("maxItem", 2000000000);
        limits.put("maxLevel", 250);
        limits.put("maxExp", 2000000000);
        npcConfig = new HashMap<>(Map.of("chaseMode", 0, "chaseDistance", 18, "boredTimer", 30));
        pk = new HashMap<>();
        pk.put("globalPK", false);
        guilds = new HashMap<>();
        guilds.put("guildPrice", 50000);
        boards = new HashMap<>();
        boards.put("maxPosts", 20);
        misc = new HashMap<>();
        misc.put("startMap", 0);
        misc.put("startX", 0);
        misc.put("startY", 0);
        misc.put("jailMap", 76);
        misc.put("chatLength", 128);
        extra = new HashMap<>();
        extra.put("maxCharacters", 3);
        extra.put("seeDistance", 11);
        extra.put("maxHairStyle", 20);
        extra.put("maxHairColor", 9);
        extra.put("maxSkin", 6);
        arenas = new HashMap<>();
        lang = new HashMap<>();
    }

    public void loadAll() {
        loadBalance();
        loadNpcs();
        loadRules();
        loadWorld();
        loadLang();
    }

    private JsonObject readJson(String fileName) {
        Path p = Path.of(configDir, fileName);
        if (!Files.exists(p)) {
            Logger.dim("CONFIG", fileName + " not found, using defaults");
            return null;
        }
        try {
            return JsonParser.parseString(Files.readString(p)).getAsJsonObject();
        } catch (Exception e) {
            Logger.warn("CONFIG", "Error reading " + fileName + ": " + e.getMessage());
            return null;
        }
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> jsonToMap(JsonObject obj) {
        return gson.fromJson(obj, Map.class);
    }

    // ─── balance.json (rates + limits + formulas) ──────────────────────────
    private void loadBalance() {
        JsonObject data = readJson("balance.json");
        if (data == null)
            return;
        if (data.has("rates"))
            rates.putAll(jsonToMap(data.getAsJsonObject("rates")));
        if (data.has("limits"))
            limits.putAll(jsonToMap(data.getAsJsonObject("limits")));
        if (data.has("formulas"))
            formulas = jsonToMap(data.getAsJsonObject("formulas"));
    }

    // ─── npcs.json (npc + drops + shops + skills + speech) ─────────────────
    @SuppressWarnings("unchecked")
    private void loadNpcs() {
        JsonObject data = readJson("npcs.json");
        if (data == null)
            return;

        if (data.has("npc"))
            npcConfig.putAll(jsonToMap(data.getAsJsonObject("npc")));

        if (data.has("shops")) {
            for (var entry : data.getAsJsonObject("shops").entrySet()) {
                shops.put(Integer.parseInt(entry.getKey()), jsonToMap(entry.getValue().getAsJsonObject()));
            }
        }

        if (data.has("drops")) {
            for (var entry : data.getAsJsonObject("drops").entrySet()) {
                List<Map<String, Object>> list = gson.fromJson(entry.getValue(), List.class);
                drops.put(Integer.parseInt(entry.getKey()), list);
            }
        }

        if (data.has("skills")) {
            for (var entry : data.getAsJsonObject("skills").entrySet()) {
                skills.put(Integer.parseInt(entry.getKey()), jsonToMap(entry.getValue().getAsJsonObject()));
            }
        }

        if (data.has("speech")) {
            for (var entry : data.getAsJsonObject("speech").entrySet()) {
                speech.put(Integer.parseInt(entry.getKey()), jsonToMap(entry.getValue().getAsJsonObject()));
            }
        }
    }

    // ─── rules.json (admin + pk + arenas) ──────────────────────────────────
    private void loadRules() {
        JsonObject data = readJson("rules.json");
        if (data == null)
            return;
        if (data.has("admin"))
            admin = jsonToMap(data.getAsJsonObject("admin"));
        if (data.has("pk"))
            pk.putAll(jsonToMap(data.getAsJsonObject("pk")));
        if (data.has("arenas"))
            arenas.putAll(jsonToMap(data.getAsJsonObject("arenas")));
    }

    // ─── world.json (guilds + boards + home + misc + extra) ────────────────
    @SuppressWarnings("unchecked")
    private void loadWorld() {
        JsonObject data = readJson("world.json");
        if (data == null)
            return;

        if (data.has("guilds"))
            guilds.putAll(jsonToMap(data.getAsJsonObject("guilds")));
        if (data.has("boards"))
            boards.putAll(jsonToMap(data.getAsJsonObject("boards")));
        if (data.has("misc"))
            misc.putAll(jsonToMap(data.getAsJsonObject("misc")));
        if (data.has("extra"))
            extra.putAll(jsonToMap(data.getAsJsonObject("extra")));

        // Home / spawn points
        if (data.has("home")) {
            JsonObject home = data.getAsJsonObject("home");
            if (home.has("spawnPoints")) {
                for (var entry : home.getAsJsonObject("spawnPoints").entrySet()) {
                    spawnPoints.put(entry.getKey(), jsonToMap(entry.getValue().getAsJsonObject()));
                }
            }
            if (home.has("levelTiers")) {
                for (var entry : home.getAsJsonObject("levelTiers").entrySet()) {
                    levelTiers.put(Integer.parseInt(entry.getKey()), entry.getValue().getAsString());
                }
            }
        }
    }

    // ─── lang.json ─────────────────────────────────────────────────────────
    private void loadLang() {
        JsonObject d = readJson("lang.json");
        if (d != null)
            lang = jsonToMap(d);
    }

    public String i18n(String key, Object... args) {
        String str = lang.containsKey(key) ? String.valueOf(lang.get(key)) : key;
        for (int i = 0; i < args.length; i++) {
            str = str.replace("{" + (i + 1) + "}", String.valueOf(args[i]));
        }
        return str;
    }

    @SuppressWarnings("unchecked")
    public boolean canUseCommand(String command, int adminLevel) {
        Map<String, Object> commands = (Map<String, Object>) admin.get("commands");
        if (commands == null || !commands.containsKey(command))
            return adminLevel >= 4;
        Object required = commands.get(command);
        if (required instanceof Number n)
            return adminLevel >= n.intValue();
        return adminLevel >= 4;
    }

    public Map<String, Object> getSpawnPoint(int level) {
        int bestTier = -1;
        for (int tierLevel : levelTiers.keySet()) {
            if (tierLevel <= level && tierLevel > bestTier)
                bestTier = tierLevel;
        }
        if (bestTier == -1)
            bestTier = 0;
        String pointKey = levelTiers.get(bestTier);
        if (pointKey == null)
            return null;
        return spawnPoints.get(pointKey);
    }

    // Getters
    public Map<Integer, Map<String, Object>> getShops() {
        return shops;
    }

    public Map<Integer, List<Map<String, Object>>> getDrops() {
        return drops;
    }

    public Map<Integer, Map<String, Object>> getSkills() {
        return skills;
    }

    public Map<String, Map<String, Object>> getSpawnPoints() {
        return spawnPoints;
    }

    public Map<Integer, String> getLevelTiers() {
        return levelTiers;
    }

    public Map<Integer, Map<String, Object>> getSpeech() {
        return speech;
    }

    public Map<String, Object> getFormulas() {
        return formulas;
    }

    public Map<String, Object> getAdmin() {
        return admin;
    }

    public Map<String, Object> getRates() {
        return rates;
    }

    public Map<String, Object> getLimits() {
        return limits;
    }

    public Map<String, Object> getNpcConfig() {
        return npcConfig;
    }

    public Map<String, Object> getPk() {
        return pk;
    }

    public Map<String, Object> getGuilds() {
        return guilds;
    }

    public Map<String, Object> getBoards() {
        return boards;
    }

    public Map<String, Object> getMisc() {
        return misc;
    }

    public Map<String, Object> getExtra() {
        return extra;
    }

    public Map<String, Object> getArenas() {
        return arenas;
    }

    public Map<String, Object> getLang() {
        return lang;
    }
}
