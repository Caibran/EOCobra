package com.eocobra.game;

import com.eocobra.utils.Logger;
import java.io.*;
import java.nio.file.*;
import java.util.*;

/**
 * Loads all game .properties config files.
 *
 * Config layout (6 files):
 * config.properties — server, version, database, data paths, timestamps
 * balance.properties — rates, limits, formulas
 * npcs.properties — npc behavior, drops, shops, skills, speech
 * rules.properties — admin commands, pk, arenas
 * world.properties — guilds, boards, home/spawns, misc, extra
 * lang.properties — language / i18n strings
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

    // Master properties (all files merged for typed getter access)
    private final Properties masterProps = new Properties();

    public ConfigLoader(String configDir) {
        this.configDir = configDir;
        initDefaults();
    }

    @SuppressWarnings("unchecked")
    private void initDefaults() {
        formulas = new HashMap<>(Map.of(
                "formulas", new HashMap<>(), "classStatBonus", new HashMap<>(),
                "expFormula", "level * level * 100", "expLoss", 0.05, "spikeDamagePercent", 0.10,
                "criticalMultiplier", 1.5, "hitRateMin", 0.2, "hitRateMax", 0.8));
        admin = new HashMap<>(Map.of("firstCharacterAdmin", true,
                "commands", new HashMap<>(), "privileges", new HashMap<>()));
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
        loadConfig();
        loadBalance();
        loadNpcs();
        loadRules();
        loadWorld();
        loadLang();
    }

    private Properties readProps(String fileName) {
        Path p = Path.of(configDir, fileName);
        Properties props = new Properties();
        if (!Files.exists(p)) {
            Logger.dim("CONFIG", fileName + " not found, using defaults");
            return props;
        }
        try (InputStream is = Files.newInputStream(p)) {
            props.load(is);
        } catch (Exception e) {
            Logger.warn("CONFIG", "Error reading " + fileName + ": " + e.getMessage());
        }
        return props;
    }

    private void mergeToMaster(Properties props) {
        for (String key : props.stringPropertyNames()) {
            masterProps.setProperty(key, props.getProperty(key));
        }
    }

    // ─── Typed getters for flat property access ────────────────────────────
    public String getString(String key, String defaultValue) {
        return masterProps.getProperty(key, defaultValue);
    }

    public int getInt(String key, int defaultValue) {
        String v = masterProps.getProperty(key);
        if (v == null)
            return defaultValue;
        try {
            return Integer.parseInt(v.trim());
        } catch (NumberFormatException e) {
            return defaultValue;
        }
    }

    public long getLong(String key, long defaultValue) {
        String v = masterProps.getProperty(key);
        if (v == null)
            return defaultValue;
        try {
            return Long.parseLong(v.trim());
        } catch (NumberFormatException e) {
            return defaultValue;
        }
    }

    public double getDouble(String key, double defaultValue) {
        String v = masterProps.getProperty(key);
        if (v == null)
            return defaultValue;
        try {
            return Double.parseDouble(v.trim());
        } catch (NumberFormatException e) {
            return defaultValue;
        }
    }

    public boolean getBoolean(String key, boolean defaultValue) {
        String v = masterProps.getProperty(key);
        if (v == null)
            return defaultValue;
        return Boolean.parseBoolean(v.trim());
    }

    // ─── config.properties ─────────────────────────────────────────────────
    private void loadConfig() {
        Properties props = readProps("config.properties");
        mergeToMaster(props);
    }

    // ─── balance.properties (rates + limits + formulas) ────────────────────
    @SuppressWarnings("unchecked")
    private void loadBalance() {
        Properties props = readProps("balance.properties");
        mergeToMaster(props);
        for (String key : props.stringPropertyNames()) {
            String value = props.getProperty(key).trim();
            if (key.startsWith("rates.")) {
                rates.put(key.substring(6), parseValue(value));
            } else if (key.startsWith("limits.")) {
                limits.put(key.substring(7), parseValue(value));
            } else if (key.startsWith("formulas.classBonus.")) {
                // formulas.classBonus.<classId>.<stat> = expr
                // Store in formulas under "classStatBonus" map
                String rest = key.substring("formulas.classBonus.".length());
                String[] parts = rest.split("\\.", 2);
                if (parts.length == 2) {
                    Map<String, Object> classStatBonus = (Map<String, Object>) formulas
                            .computeIfAbsent("classStatBonus", k -> new HashMap<>());
                    Map<String, Object> classMap = (Map<String, Object>) classStatBonus
                            .computeIfAbsent(parts[0], k -> new HashMap<>());
                    ((Map<String, Object>) classMap).put(parts[1], value);
                }
            } else if (key.startsWith("formulas.")) {
                String subKey = key.substring(9);
                if (subKey.equals("hp") || subKey.equals("tp") || subKey.equals("sp")
                        || subKey.equals("maxWeight") || subKey.equals("minDamage")
                        || subKey.equals("maxDamage") || subKey.equals("accuracy")
                        || subKey.equals("evade") || subKey.equals("armor")) {
                    // These are sub-formulas stored under "formulas" key
                    Map<String, Object> subFormulas = (Map<String, Object>) formulas
                            .computeIfAbsent("formulas", k -> new HashMap<>());
                    ((Map<String, Object>) subFormulas).put(subKey, value);
                } else {
                    formulas.put(subKey, parseValue(value));
                }
            }
        }
    }

    // ─── npcs.properties (npc + drops + shops + skills + speech) ───────────
    @SuppressWarnings("unchecked")
    private void loadNpcs() {
        Properties props = readProps("npcs.properties");
        mergeToMaster(props);
        for (String key : props.stringPropertyNames()) {
            String value = props.getProperty(key).trim();
            if (key.startsWith("npc.")) {
                npcConfig.put(key.substring(4), parseValue(value));
            } else if (key.startsWith("drops.")) {
                // drops.<npcId>.<index> = <itemId>,<min>,<max>,<rate>
                String rest = key.substring(6);
                String[] parts = rest.split("\\.", 2);
                if (parts.length == 2) {
                    int npcId = Integer.parseInt(parts[0]);
                    String[] vals = value.split(",");
                    if (vals.length >= 4) {
                        Map<String, Object> drop = new HashMap<>();
                        drop.put("id", Integer.parseInt(vals[0].trim()));
                        drop.put("min", Integer.parseInt(vals[1].trim()));
                        drop.put("max", Integer.parseInt(vals[2].trim()));
                        drop.put("rate", Double.parseDouble(vals[3].trim()));
                        drops.computeIfAbsent(npcId, k -> new ArrayList<>()).add(drop);
                    }
                }
            } else if (key.startsWith("shops.")) {
                // shops.<npcId>.name or shops.<npcId>.trades
                String rest = key.substring(6);
                String[] parts = rest.split("\\.", 2);
                if (parts.length == 2) {
                    int npcId = Integer.parseInt(parts[0]);
                    Map<String, Object> shop = shops.computeIfAbsent(npcId, k -> new HashMap<>());
                    if (parts[1].equals("trades")) {
                        List<Map<String, Object>> tradeList = new ArrayList<>();
                        for (String entry : value.split(";")) {
                            String[] vals = entry.trim().split(",");
                            if (vals.length >= 3) {
                                Map<String, Object> trade = new HashMap<>();
                                trade.put("id", Integer.parseInt(vals[0].trim()));
                                trade.put("buy", Integer.parseInt(vals[1].trim()));
                                trade.put("sell", Integer.parseInt(vals[2].trim()));
                                tradeList.add(trade);
                            }
                        }
                        shop.put("trades", tradeList);
                    } else {
                        shop.put(parts[1], parseValue(value));
                    }
                }
            } else if (key.startsWith("skills.")) {
                String rest = key.substring(7);
                String[] parts = rest.split("\\.", 2);
                if (parts.length == 2) {
                    int npcId = Integer.parseInt(parts[0]);
                    Map<String, Object> skill = skills.computeIfAbsent(npcId, k -> new HashMap<>());
                    if (parts[1].equals("list")) {
                        List<Map<String, Object>> skillList = new ArrayList<>();
                        for (String entry : value.split(";")) {
                            String[] vals = entry.trim().split(",");
                            if (vals.length >= 8) {
                                Map<String, Object> s = new HashMap<>();
                                s.put("id", Integer.parseInt(vals[0].trim()));
                                s.put("levelReq", Integer.parseInt(vals[1].trim()));
                                s.put("classReq", Integer.parseInt(vals[2].trim()));
                                s.put("cost", Integer.parseInt(vals[3].trim()));
                                s.put("skillReq1", Integer.parseInt(vals[4].trim()));
                                s.put("skillReq2", Integer.parseInt(vals[5].trim()));
                                s.put("skillReq3", Integer.parseInt(vals[6].trim()));
                                s.put("skillReq4", Integer.parseInt(vals[7].trim()));
                                skillList.add(s);
                            }
                        }
                        skill.put("list", skillList);
                    } else {
                        skill.put(parts[1], parseValue(value));
                    }
                }
            } else if (key.startsWith("speech.")) {
                String rest = key.substring(7);
                String[] parts = rest.split("\\.", 2);
                if (parts.length == 2) {
                    int npcId = Integer.parseInt(parts[0]);
                    Map<String, Object> speechEntry = speech.computeIfAbsent(npcId, k -> new HashMap<>());
                    if (parts[1].equals("messages")) {
                        List<String> messages = new ArrayList<>(Arrays.asList(value.split(";")));
                        speechEntry.put("messages", messages);
                    } else {
                        speechEntry.put(parts[1], parseValue(value));
                    }
                }
            }
        }
    }

    // ─── rules.properties (admin + pk + arenas) ────────────────────────────
    private void loadRules() {
        Properties props = readProps("rules.properties");
        mergeToMaster(props);
        Map<String, Object> commands = new HashMap<>();
        Map<String, Object> privileges = new HashMap<>();
        for (String key : props.stringPropertyNames()) {
            String value = props.getProperty(key).trim();
            if (key.equals("admin.firstCharacterAdmin")) {
                admin.put("firstCharacterAdmin", Boolean.parseBoolean(value));
            } else if (key.startsWith("admin.cmd.")) {
                commands.put(key.substring(10), parseValue(value));
            } else if (key.startsWith("admin.priv.")) {
                privileges.put(key.substring(11), parseValue(value));
            } else if (key.startsWith("pk.")) {
                pk.put(key.substring(3), parseValue(value));
            } else if (key.startsWith("arenas.")) {
                arenas.put(key.substring(7), parseValue(value));
            }
        }
        if (!commands.isEmpty())
            admin.put("commands", commands);
        if (!privileges.isEmpty())
            admin.put("privileges", privileges);
    }

    // ─── world.properties (guilds + boards + home + misc + extra) ──────────
    @SuppressWarnings("unchecked")
    private void loadWorld() {
        Properties props = readProps("world.properties");
        mergeToMaster(props);
        for (String key : props.stringPropertyNames()) {
            String value = props.getProperty(key).trim();
            if (key.startsWith("guilds.")) {
                guilds.put(key.substring(7), parseValue(value));
            } else if (key.startsWith("boards.")) {
                boards.put(key.substring(7), parseValue(value));
            } else if (key.startsWith("misc.")) {
                misc.put(key.substring(5), parseValue(value));
            } else if (key.startsWith("extra.")) {
                extra.put(key.substring(6), parseValue(value));
            } else if (key.startsWith("home.spawn.")) {
                // home.spawn.<name>.<prop> = value
                String rest = key.substring(11);
                String[] parts = rest.split("\\.", 2);
                if (parts.length == 2) {
                    Map<String, Object> point = spawnPoints.computeIfAbsent(parts[0], k -> new HashMap<>());
                    point.put(parts[1], parseValue(value));
                }
            } else if (key.startsWith("home.tier.")) {
                String levelStr = key.substring(10);
                levelTiers.put(Integer.parseInt(levelStr), value);
            }
        }
    }

    // ─── lang.properties ──────────────────────────────────────────────────
    private void loadLang() {
        Properties props = readProps("lang.properties");
        for (String key : props.stringPropertyNames()) {
            lang.put(key, props.getProperty(key));
        }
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

    // ─── Value parser ──────────────────────────────────────────────────────
    private static Object parseValue(String value) {
        if (value.isEmpty())
            return "";
        if (value.equalsIgnoreCase("true"))
            return true;
        if (value.equalsIgnoreCase("false"))
            return false;
        // Try integer
        try {
            return Integer.parseInt(value);
        } catch (NumberFormatException ignored) {
        }
        // Try long
        try {
            return Long.parseLong(value);
        } catch (NumberFormatException ignored) {
        }
        // Try double
        try {
            return Double.parseDouble(value);
        } catch (NumberFormatException ignored) {
        }
        return value;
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
