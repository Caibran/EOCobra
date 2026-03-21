package com.eocobra.db;

import com.eocobra.utils.Logger;
import java.nio.file.*;
import java.sql.*;
import java.util.*;

/**
 * SQLite database wrapper for persistent account, character, and ban storage.
 */
public class Database {
    private final Connection conn;

    public Database(String dbPath) {
        try {
            Path dir = Path.of(dbPath).getParent();
            if (dir != null)
                Files.createDirectories(dir);
            conn = DriverManager.getConnection("jdbc:sqlite:" + dbPath);
            try (var stmt = conn.createStatement()) {
                stmt.execute("PRAGMA journal_mode = WAL");
            }
            try (var stmt = conn.createStatement()) {
                stmt.execute("PRAGMA foreign_keys = ON");
            }
            createSchema();
        } catch (Exception e) {
            throw new RuntimeException("Database init failed: " + e.getMessage(), e);
        }
    }

    private void createSchema() throws SQLException {
        try (var stmt = conn.createStatement()) {
            stmt.executeUpdate(
                    """
                            CREATE TABLE IF NOT EXISTS accounts (
                                id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                                password TEXT NOT NULL, salt TEXT NOT NULL DEFAULT 'eocobra',
                                fullname TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '',
                                email TEXT NOT NULL DEFAULT '', computer TEXT NOT NULL DEFAULT '',
                                hdid TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), last_login TEXT
                            )""");
            stmt.executeUpdate(
                    """
                            CREATE TABLE IF NOT EXISTS characters (
                                id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
                                name TEXT NOT NULL UNIQUE COLLATE NOCASE, level INTEGER NOT NULL DEFAULT 1,
                                exp INTEGER NOT NULL DEFAULT 0, gender INTEGER NOT NULL DEFAULT 0,
                                hairstyle INTEGER NOT NULL DEFAULT 1, haircolor INTEGER NOT NULL DEFAULT 0,
                                race INTEGER NOT NULL DEFAULT 0, admin INTEGER NOT NULL DEFAULT 0,
                                class_id INTEGER NOT NULL DEFAULT 0, map_id INTEGER NOT NULL DEFAULT 192,
                                x INTEGER NOT NULL DEFAULT 7, y INTEGER NOT NULL DEFAULT 6,
                                direction INTEGER NOT NULL DEFAULT 2, hp INTEGER NOT NULL DEFAULT 100,
                                max_hp INTEGER NOT NULL DEFAULT 100, tp INTEGER NOT NULL DEFAULT 50,
                                max_tp INTEGER NOT NULL DEFAULT 50, str INTEGER NOT NULL DEFAULT 0,
                                intl INTEGER NOT NULL DEFAULT 0, wis INTEGER NOT NULL DEFAULT 0,
                                agi INTEGER NOT NULL DEFAULT 0, con INTEGER NOT NULL DEFAULT 0,
                                cha INTEGER NOT NULL DEFAULT 0, statpoints INTEGER NOT NULL DEFAULT 0,
                                skillpoints INTEGER NOT NULL DEFAULT 0, karma INTEGER NOT NULL DEFAULT 1000,
                                usage INTEGER NOT NULL DEFAULT 0, sitting INTEGER NOT NULL DEFAULT 0,
                                hidden INTEGER NOT NULL DEFAULT 0, title TEXT NOT NULL DEFAULT '',
                                partner TEXT NOT NULL DEFAULT '', guild_name TEXT NOT NULL DEFAULT '',
                                guild_rank TEXT NOT NULL DEFAULT '', guild_tag TEXT NOT NULL DEFAULT '   ',
                                guild_rank_num INTEGER NOT NULL DEFAULT 0, goldbank INTEGER NOT NULL DEFAULT 0,
                                bankmax INTEGER NOT NULL DEFAULT 0, home TEXT NOT NULL DEFAULT '',
                                fiance TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
                            )""");
            stmt.executeUpdate("""
                    CREATE TABLE IF NOT EXISTS inventory (
                        character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
                        item_id INTEGER NOT NULL, amount INTEGER NOT NULL DEFAULT 1,
                        PRIMARY KEY (character_id, item_id)
                    )""");
            stmt.executeUpdate("""
                    CREATE TABLE IF NOT EXISTS spells (
                        character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
                        spell_id INTEGER NOT NULL, level INTEGER NOT NULL DEFAULT 0,
                        PRIMARY KEY (character_id, spell_id)
                    )""");
            stmt.executeUpdate("""
                    CREATE TABLE IF NOT EXISTS paperdoll (
                        character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
                        slot INTEGER NOT NULL, item_id INTEGER NOT NULL DEFAULT 0,
                        PRIMARY KEY (character_id, slot)
                    )""");
            stmt.executeUpdate("""
                    CREATE TABLE IF NOT EXISTS bans (
                        id INTEGER PRIMARY KEY AUTOINCREMENT, ip TEXT, hdid INTEGER, username TEXT,
                        reason TEXT NOT NULL DEFAULT '', expires INTEGER NOT NULL DEFAULT 0,
                        created_at TEXT NOT NULL DEFAULT (datetime('now'))
                    )""");
            stmt.executeUpdate(
                    """
                            CREATE TABLE IF NOT EXISTS guilds (
                                tag TEXT PRIMARY KEY COLLATE NOCASE, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
                                description TEXT NOT NULL DEFAULT '', ranks TEXT NOT NULL DEFAULT 'Leader,Co-Leader,Officer,Veteran,Member,New,,,',
                                bank INTEGER NOT NULL DEFAULT 0, created_by TEXT NOT NULL DEFAULT '',
                                created_at TEXT NOT NULL DEFAULT (datetime('now'))
                            )""");
            stmt.executeUpdate("""
                    CREATE TABLE IF NOT EXISTS guild_members (
                        guild_tag TEXT NOT NULL REFERENCES guilds(tag) ON DELETE CASCADE,
                        character_name TEXT NOT NULL COLLATE NOCASE, rank INTEGER NOT NULL DEFAULT 9,
                        PRIMARY KEY (guild_tag, character_name)
                    )""");
            stmt.executeUpdate("""
                    CREATE TABLE IF NOT EXISTS bank_items (
                        character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
                        item_id INTEGER NOT NULL, amount INTEGER NOT NULL DEFAULT 1,
                        PRIMARY KEY (character_id, item_id)
                    )""");
            stmt.executeUpdate("""
                    CREATE TABLE IF NOT EXISTS board_posts (
                        id INTEGER PRIMARY KEY AUTOINCREMENT, board_id INTEGER NOT NULL,
                        author TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
                        created_at TEXT NOT NULL DEFAULT (datetime('now'))
                    )""");
            // Indexes
            stmt.executeUpdate("CREATE INDEX IF NOT EXISTS idx_characters_account ON characters(account_id)");
            stmt.executeUpdate("CREATE INDEX IF NOT EXISTS idx_characters_name ON characters(name)");
            stmt.executeUpdate("CREATE INDEX IF NOT EXISTS idx_bans_ip ON bans(ip)");
            stmt.executeUpdate("CREATE INDEX IF NOT EXISTS idx_board_posts ON board_posts(board_id)");
        }
    }

    // ─── Accounts ──────────────────────────────────────────────────────────
    public boolean accountExists(String username) {
        try (var ps = conn.prepareStatement("SELECT 1 FROM accounts WHERE username = ?")) {
            ps.setString(1, username);
            return ps.executeQuery().next();
        } catch (SQLException e) {
            return false;
        }
    }

    public long createAccount(String username, String password, String salt, String fullname, String location,
            String email, String computer, String hdid) {
        try (var ps = conn.prepareStatement(
                "INSERT INTO accounts (username,password,salt,fullname,location,email,computer,hdid) VALUES (?,?,?,?,?,?,?,?)",
                Statement.RETURN_GENERATED_KEYS)) {
            ps.setString(1, username);
            ps.setString(2, password);
            ps.setString(3, salt);
            ps.setString(4, fullname);
            ps.setString(5, location);
            ps.setString(6, email);
            ps.setString(7, computer);
            ps.setString(8, hdid);
            ps.executeUpdate();
            var rs = ps.getGeneratedKeys();
            return rs.next() ? rs.getLong(1) : -1;
        } catch (SQLException e) {
            Logger.error("DB", "createAccount: " + e.getMessage());
            return -1;
        }
    }

    public Map<String, Object> getAccount(String username) {
        try (var ps = conn.prepareStatement("SELECT id, username, password, salt FROM accounts WHERE username = ?")) {
            ps.setString(1, username);
            var rs = ps.executeQuery();
            if (!rs.next())
                return null;
            return Map.of("id", rs.getLong("id"), "username", rs.getString("username"), "password",
                    rs.getString("password"), "salt", rs.getString("salt"));
        } catch (SQLException e) {
            return null;
        }
    }

    public void updatePassword(String username, String newPassword) {
        try (var ps = conn.prepareStatement("UPDATE accounts SET password = ? WHERE username = ?")) {
            ps.setString(1, newPassword);
            ps.setString(2, username);
            ps.executeUpdate();
        } catch (SQLException ignored) {
        }
    }

    public void updateLastLogin(String username) {
        try (var ps = conn.prepareStatement("UPDATE accounts SET last_login = datetime('now') WHERE username = ?")) {
            ps.setString(1, username);
            ps.executeUpdate();
        } catch (SQLException ignored) {
        }
    }

    // ─── Characters ────────────────────────────────────────────────────────
    public boolean characterExists(String name) {
        try (var ps = conn.prepareStatement("SELECT 1 FROM characters WHERE name = ?")) {
            ps.setString(1, name);
            return ps.executeQuery().next();
        } catch (SQLException e) {
            return false;
        }
    }

    public List<Map<String, Object>> getCharactersByAccount(long accountId) {
        try (var ps = conn.prepareStatement("SELECT * FROM characters WHERE account_id = ? ORDER BY id")) {
            ps.setLong(1, accountId);
            return resultSetToList(ps.executeQuery());
        } catch (SQLException e) {
            return List.of();
        }
    }

    public Map<String, Object> getCharacter(long id) {
        try (var ps = conn.prepareStatement("SELECT * FROM characters WHERE id = ?")) {
            ps.setLong(1, id);
            var rs = ps.executeQuery();
            return rs.next() ? resultSetToMap(rs) : null;
        } catch (SQLException e) {
            return null;
        }
    }

    public Map<String, Object> getCharacterByName(String name) {
        try (var ps = conn.prepareStatement("SELECT * FROM characters WHERE name = ?")) {
            ps.setString(1, name);
            var rs = ps.executeQuery();
            return rs.next() ? resultSetToMap(rs) : null;
        } catch (SQLException e) {
            return null;
        }
    }

    public long createCharacter(long accountId, String name, int gender, int hairstyle, int haircolor, int race,
            int defaultMap, int defaultX, int defaultY) {
        try (var ps = conn.prepareStatement(
                "INSERT INTO characters (account_id,name,gender,hairstyle,haircolor,race,map_id,x,y) VALUES (?,?,?,?,?,?,?,?,?)",
                Statement.RETURN_GENERATED_KEYS)) {
            ps.setLong(1, accountId);
            ps.setString(2, name);
            ps.setInt(3, gender);
            ps.setInt(4, hairstyle);
            ps.setInt(5, haircolor);
            ps.setInt(6, race);
            ps.setInt(7, defaultMap);
            ps.setInt(8, defaultX);
            ps.setInt(9, defaultY);
            ps.executeUpdate();
            var rs = ps.getGeneratedKeys();
            return rs.next() ? rs.getLong(1) : -1;
        } catch (SQLException e) {
            Logger.error("DB", "createCharacter: " + e.getMessage());
            return -1;
        }
    }

    public boolean deleteCharacter(long id, long accountId) {
        try (var ps = conn.prepareStatement("DELETE FROM characters WHERE id = ? AND account_id = ?")) {
            ps.setLong(1, id);
            ps.setLong(2, accountId);
            return ps.executeUpdate() > 0;
        } catch (SQLException e) {
            return false;
        }
    }

    public void saveCharacter(Map<String, Object> c) {
        try (var ps = conn.prepareStatement("""
                UPDATE characters SET level=?,exp=?,map_id=?,x=?,y=?,direction=?,hp=?,max_hp=?,tp=?,max_tp=?,
                str=?,intl=?,wis=?,agi=?,con=?,cha=?,statpoints=?,skillpoints=?,karma=?,usage=?,
                sitting=?,hidden=?,title=?,partner=?,guild_name=?,guild_rank=?,guild_tag=?,guild_rank_num=?,
                class_id=?,goldbank=?,bankmax=?,home=?,fiance=? WHERE id=?""")) {
            ps.setInt(1, getInt(c, "level"));
            ps.setInt(2, getInt(c, "exp"));
            ps.setInt(3, getInt(c, "mapId"));
            ps.setInt(4, getInt(c, "x"));
            ps.setInt(5, getInt(c, "y"));
            ps.setInt(6, getInt(c, "direction"));
            ps.setInt(7, getInt(c, "hp"));
            ps.setInt(8, getInt(c, "maxHp"));
            ps.setInt(9, getInt(c, "tp"));
            ps.setInt(10, getInt(c, "maxTp"));
            ps.setInt(11, getInt(c, "str"));
            ps.setInt(12, getInt(c, "intl"));
            ps.setInt(13, getInt(c, "wis"));
            ps.setInt(14, getInt(c, "agi"));
            ps.setInt(15, getInt(c, "con"));
            ps.setInt(16, getInt(c, "cha"));
            ps.setInt(17, getInt(c, "statpoints"));
            ps.setInt(18, getInt(c, "skillpoints"));
            ps.setInt(19, getInt(c, "karma"));
            ps.setInt(20, getInt(c, "usage"));
            ps.setInt(21, getInt(c, "sitting"));
            ps.setInt(22, getInt(c, "hidden"));
            ps.setString(23, getStr(c, "title"));
            ps.setString(24, getStr(c, "partner"));
            ps.setString(25, getStr(c, "guildName"));
            ps.setString(26, getStr(c, "guildRank"));
            ps.setString(27, getStr(c, "guildTag"));
            ps.setInt(28, getInt(c, "guildRankNum"));
            ps.setInt(29, getInt(c, "clas"));
            ps.setInt(30, getInt(c, "goldbank"));
            ps.setInt(31, getInt(c, "bankmax"));
            ps.setString(32, getStr(c, "home"));
            ps.setString(33, getStr(c, "fiance"));
            ps.setLong(34, getLong(c, "id"));
            ps.executeUpdate();
        } catch (SQLException e) {
            Logger.error("DB", "saveCharacter: " + e.getMessage());
        }
    }

    // ─── Inventory ─────────────────────────────────────────────────────────
    public List<Map<String, Object>> getInventory(long characterId) {
        try (var ps = conn.prepareStatement("SELECT item_id, amount FROM inventory WHERE character_id = ?")) {
            ps.setLong(1, characterId);
            return resultSetToList(ps.executeQuery());
        } catch (SQLException e) {
            return List.of();
        }
    }

    public void setInventoryItem(long characterId, int itemId, int amount) {
        try {
            if (amount <= 0) {
                try (var ps = conn.prepareStatement("DELETE FROM inventory WHERE character_id = ? AND item_id = ?")) {
                    ps.setLong(1, characterId);
                    ps.setInt(2, itemId);
                    ps.executeUpdate();
                }
            } else {
                try (var ps = conn.prepareStatement(
                        "INSERT INTO inventory (character_id,item_id,amount) VALUES (?,?,?) ON CONFLICT(character_id,item_id) DO UPDATE SET amount = ?")) {
                    ps.setLong(1, characterId);
                    ps.setInt(2, itemId);
                    ps.setInt(3, amount);
                    ps.setInt(4, amount);
                    ps.executeUpdate();
                }
            }
        } catch (SQLException e) {
            Logger.error("DB", "setInventoryItem: " + e.getMessage());
        }
    }

    // ─── Spells ────────────────────────────────────────────────────────────
    public List<Map<String, Object>> getSpells(long characterId) {
        try (var ps = conn.prepareStatement("SELECT spell_id, level FROM spells WHERE character_id = ?")) {
            ps.setLong(1, characterId);
            return resultSetToList(ps.executeQuery());
        } catch (SQLException e) {
            return List.of();
        }
    }

    public void setSpell(long characterId, int spellId, int level) {
        try {
            if (level <= 0) {
                try (var ps = conn.prepareStatement("DELETE FROM spells WHERE character_id = ? AND spell_id = ?")) {
                    ps.setLong(1, characterId);
                    ps.setInt(2, spellId);
                    ps.executeUpdate();
                }
            } else {
                try (var ps = conn.prepareStatement(
                        "INSERT INTO spells (character_id,spell_id,level) VALUES (?,?,?) ON CONFLICT(character_id,spell_id) DO UPDATE SET level = ?")) {
                    ps.setLong(1, characterId);
                    ps.setInt(2, spellId);
                    ps.setInt(3, level);
                    ps.setInt(4, level);
                    ps.executeUpdate();
                }
            }
        } catch (SQLException e) {
            Logger.error("DB", "setSpell: " + e.getMessage());
        }
    }

    // ─── Paperdoll ─────────────────────────────────────────────────────────
    public int[] getPaperdoll(long characterId) {
        int[] paperdoll = new int[15];
        try (var ps = conn
                .prepareStatement("SELECT slot, item_id FROM paperdoll WHERE character_id = ? ORDER BY slot")) {
            ps.setLong(1, characterId);
            var rs = ps.executeQuery();
            while (rs.next()) {
                int slot = rs.getInt("slot");
                if (slot >= 0 && slot < 15)
                    paperdoll[slot] = rs.getInt("item_id");
            }
        } catch (SQLException ignored) {
        }
        return paperdoll;
    }

    public void setPaperdollSlot(long characterId, int slot, int itemId) {
        try {
            if (itemId <= 0) {
                try (var ps = conn.prepareStatement("DELETE FROM paperdoll WHERE character_id = ? AND slot = ?")) {
                    ps.setLong(1, characterId);
                    ps.setInt(2, slot);
                    ps.executeUpdate();
                }
            } else {
                try (var ps = conn.prepareStatement(
                        "INSERT INTO paperdoll (character_id,slot,item_id) VALUES (?,?,?) ON CONFLICT(character_id,slot) DO UPDATE SET item_id = ?")) {
                    ps.setLong(1, characterId);
                    ps.setInt(2, slot);
                    ps.setInt(3, itemId);
                    ps.setInt(4, itemId);
                    ps.executeUpdate();
                }
            }
        } catch (SQLException ignored) {
        }
    }

    // ─── Bans ──────────────────────────────────────────────────────────────
    public Map<String, Object> checkBan(String ip, int hdid) {
        long now = System.currentTimeMillis() / 1000;
        try {
            if (ip != null) {
                try (var ps = conn
                        .prepareStatement("SELECT expires FROM bans WHERE ip = ? AND (expires = 0 OR expires > ?)")) {
                    ps.setString(1, ip);
                    ps.setLong(2, now);
                    var rs = ps.executeQuery();
                    if (rs.next())
                        return Map.of("expires", rs.getLong("expires"));
                }
            }
            if (hdid > 0) {
                try (var ps = conn
                        .prepareStatement("SELECT expires FROM bans WHERE hdid = ? AND (expires = 0 OR expires > ?)")) {
                    ps.setInt(1, hdid);
                    ps.setLong(2, now);
                    var rs = ps.executeQuery();
                    if (rs.next())
                        return Map.of("expires", rs.getLong("expires"));
                }
            }
        } catch (SQLException ignored) {
        }
        return null;
    }

    public void addBan(String ip, int hdid, String username, String reason, int durationMinutes) {
        long expires = durationMinutes == 0 ? 0 : System.currentTimeMillis() / 1000 + (long) durationMinutes * 60;
        try (var ps = conn.prepareStatement("INSERT INTO bans (ip,hdid,username,reason,expires) VALUES (?,?,?,?,?)")) {
            ps.setString(1, ip);
            ps.setInt(2, hdid);
            ps.setString(3, username);
            ps.setString(4, reason);
            ps.setLong(5, expires);
            ps.executeUpdate();
        } catch (SQLException ignored) {
        }
    }

    // ─── Guilds ────────────────────────────────────────────────────────────
    public void createGuild(String tag, String name, String createdBy) {
        try {
            try (var ps = conn.prepareStatement("INSERT INTO guilds (tag,name,created_by) VALUES (?,?,?)")) {
                ps.setString(1, tag);
                ps.setString(2, name);
                ps.setString(3, createdBy);
                ps.executeUpdate();
            }
            try (var ps = conn
                    .prepareStatement("INSERT INTO guild_members (guild_tag,character_name,rank) VALUES (?,?,0)")) {
                ps.setString(1, tag);
                ps.setString(2, createdBy);
                ps.executeUpdate();
            }
        } catch (SQLException e) {
            Logger.error("DB", "createGuild: " + e.getMessage());
        }
    }

    public Map<String, Object> getGuild(String tag) {
        try (var ps = conn.prepareStatement("SELECT * FROM guilds WHERE tag = ?")) {
            ps.setString(1, tag);
            var rs = ps.executeQuery();
            if (!rs.next())
                return null;
            Map<String, Object> guild = new HashMap<>();
            guild.put("tag", rs.getString("tag"));
            guild.put("name", rs.getString("name"));
            guild.put("description", rs.getString("description"));
            guild.put("bank", rs.getInt("bank"));
            guild.put("ranks", Arrays.asList(rs.getString("ranks").split(",")));
            return guild;
        } catch (SQLException e) {
            return null;
        }
    }

    public void deleteGuild(String tag) {
        try {
            try (var ps = conn.prepareStatement("DELETE FROM guild_members WHERE guild_tag = ?")) {
                ps.setString(1, tag);
                ps.executeUpdate();
            }
            try (var ps = conn.prepareStatement("DELETE FROM guilds WHERE tag = ?")) {
                ps.setString(1, tag);
                ps.executeUpdate();
            }
        } catch (SQLException ignored) {
        }
    }

    public void addGuildMember(String tag, String name, int rank) {
        try (var ps = conn.prepareStatement(
                "INSERT OR REPLACE INTO guild_members (guild_tag,character_name,rank) VALUES (?,?,?)")) {
            ps.setString(1, tag);
            ps.setString(2, name);
            ps.setInt(3, rank);
            ps.executeUpdate();
        } catch (SQLException ignored) {
        }
    }

    public void removeGuildMember(String tag, String name) {
        try (var ps = conn.prepareStatement("DELETE FROM guild_members WHERE guild_tag = ? AND character_name = ?")) {
            ps.setString(1, tag);
            ps.setString(2, name);
            ps.executeUpdate();
        } catch (SQLException ignored) {
        }
    }

    public List<Map<String, Object>> getGuildMembers(String tag) {
        try (var ps = conn.prepareStatement(
                "SELECT character_name as name, rank FROM guild_members WHERE guild_tag = ? ORDER BY rank")) {
            ps.setString(1, tag);
            return resultSetToList(ps.executeQuery());
        } catch (SQLException e) {
            return List.of();
        }
    }

    public Map<String, Object> getGuildMember(String tag, String name) {
        try (var ps = conn.prepareStatement(
                "SELECT character_name as name, rank FROM guild_members WHERE guild_tag = ? AND character_name = ? COLLATE NOCASE")) {
            ps.setString(1, tag);
            ps.setString(2, name);
            var rs = ps.executeQuery();
            return rs.next() ? resultSetToMap(rs) : null;
        } catch (SQLException e) {
            return null;
        }
    }

    public void setGuildMemberRank(String tag, String name, int rank) {
        try (var ps = conn.prepareStatement(
                "UPDATE guild_members SET rank = ? WHERE guild_tag = ? AND character_name = ? COLLATE NOCASE")) {
            ps.setInt(1, rank);
            ps.setString(2, tag);
            ps.setString(3, name);
            ps.executeUpdate();
        } catch (SQLException ignored) {
        }
    }

    public void updateGuildDescription(String tag, String description) {
        try (var ps = conn.prepareStatement("UPDATE guilds SET description = ? WHERE tag = ?")) {
            ps.setString(1, description);
            ps.setString(2, tag);
            ps.executeUpdate();
        } catch (SQLException ignored) {
        }
    }

    public void updateGuildRanks(String tag, List<String> ranks) {
        try (var ps = conn.prepareStatement("UPDATE guilds SET ranks = ? WHERE tag = ?")) {
            ps.setString(1, String.join(",", ranks));
            ps.setString(2, tag);
            ps.executeUpdate();
        } catch (SQLException ignored) {
        }
    }

    public void depositGuildBank(String tag, int amount) {
        try (var ps = conn.prepareStatement("UPDATE guilds SET bank = bank + ? WHERE tag = ?")) {
            ps.setInt(1, amount);
            ps.setString(2, tag);
            ps.executeUpdate();
        } catch (SQLException ignored) {
        }
    }

    public void updateCharacterGuild(long charId, String tag, String name, String rank, int rankNum) {
        try (var ps = conn.prepareStatement(
                "UPDATE characters SET guild_tag=?,guild_name=?,guild_rank=?,guild_rank_num=? WHERE id=?")) {
            ps.setString(1, tag);
            ps.setString(2, name);
            ps.setString(3, rank);
            ps.setInt(4, rankNum);
            ps.setLong(5, charId);
            ps.executeUpdate();
        } catch (SQLException ignored) {
        }
    }

    public List<Map<String, Object>> searchGuilds(String query) {
        try (var ps = conn.prepareStatement("SELECT tag, name FROM guilds WHERE name LIKE ? OR tag LIKE ? LIMIT 10")) {
            ps.setString(1, "%" + query + "%");
            ps.setString(2, "%" + query + "%");
            return resultSetToList(ps.executeQuery());
        } catch (SQLException e) {
            return List.of();
        }
    }

    // ─── Counts ────────────────────────────────────────────────────────────
    public int countAccounts() {
        return countTable("accounts");
    }

    public int countCharacters() {
        return countTable("characters");
    }

    public int countGuilds() {
        return countTable("guilds");
    }

    private int countTable(String table) {
        try (var ps = conn.prepareStatement("SELECT COUNT(*) as n FROM " + table)) {
            var rs = ps.executeQuery();
            return rs.next() ? rs.getInt("n") : 0;
        } catch (SQLException e) {
            return 0;
        }
    }

    public int getAdminCount() {
        try (var ps = conn.prepareStatement("SELECT COUNT(*) as cnt FROM characters WHERE admin > 0")) {
            var rs = ps.executeQuery();
            return rs.next() ? rs.getInt("cnt") : 0;
        } catch (SQLException e) {
            return 0;
        }
    }

    public void setCharacterAdmin(long charId, int adminLevel) {
        try (var ps = conn.prepareStatement("UPDATE characters SET admin = ? WHERE id = ?")) {
            ps.setInt(1, adminLevel);
            ps.setLong(2, charId);
            ps.executeUpdate();
        } catch (SQLException ignored) {
        }
    }

    // ─── Bank / Locker ──────────────────────────────────────────────────────
    public void setGoldbank(long characterId, int amount) {
        try (var ps = conn.prepareStatement("UPDATE characters SET goldbank = ? WHERE id = ?")) {
            ps.setInt(1, amount);
            ps.setLong(2, characterId);
            ps.executeUpdate();
        } catch (SQLException ignored) {
        }
    }

    public List<Map<String, Object>> getBankItems(long characterId) {
        try (var ps = conn.prepareStatement("SELECT item_id, amount FROM bank_items WHERE character_id = ?")) {
            ps.setLong(1, characterId);
            return resultSetToList(ps.executeQuery());
        } catch (SQLException e) {
            return List.of();
        }
    }

    public void setBankItem(long characterId, int itemId, int amount) {
        try {
            if (amount <= 0) {
                try (var ps = conn.prepareStatement("DELETE FROM bank_items WHERE character_id = ? AND item_id = ?")) {
                    ps.setLong(1, characterId);
                    ps.setInt(2, itemId);
                    ps.executeUpdate();
                }
            } else {
                try (var ps = conn.prepareStatement(
                        "INSERT INTO bank_items (character_id,item_id,amount) VALUES (?,?,?) ON CONFLICT(character_id,item_id) DO UPDATE SET amount = ?")) {
                    ps.setLong(1, characterId);
                    ps.setInt(2, itemId);
                    ps.setInt(3, amount);
                    ps.setInt(4, amount);
                    ps.executeUpdate();
                }
            }
        } catch (SQLException ignored) {
        }
    }

    public void setBankmax(long characterId, int bankmax) {
        try (var ps = conn.prepareStatement("UPDATE characters SET bankmax = ? WHERE id = ?")) {
            ps.setInt(1, bankmax);
            ps.setLong(2, characterId);
            ps.executeUpdate();
        } catch (SQLException ignored) {
        }
    }

    public void setCharacterLook(long characterId, int hairstyle, int haircolor) {
        try (var ps = conn.prepareStatement("UPDATE characters SET hairstyle=?,haircolor=? WHERE id=?")) {
            ps.setInt(1, hairstyle);
            ps.setInt(2, haircolor);
            ps.setLong(3, characterId);
            ps.executeUpdate();
        } catch (SQLException ignored) {
        }
    }

    public void setCharacterPartner(long characterId, String partner) {
        try (var ps = conn.prepareStatement("UPDATE characters SET partner = ? WHERE id = ?")) {
            ps.setString(1, partner);
            ps.setLong(2, characterId);
            ps.executeUpdate();
        } catch (SQLException ignored) {
        }
    }

    public void setCharacterHome(long characterId, String home) {
        try (var ps = conn.prepareStatement("UPDATE characters SET home = ? WHERE id = ?")) {
            ps.setString(1, home);
            ps.setLong(2, characterId);
            ps.executeUpdate();
        } catch (SQLException ignored) {
        }
    }

    public void setCharacterFiance(long characterId, String fiance) {
        try (var ps = conn.prepareStatement("UPDATE characters SET fiance = ? WHERE id = ?")) {
            ps.setString(1, fiance);
            ps.setLong(2, characterId);
            ps.executeUpdate();
        } catch (SQLException ignored) {
        }
    }

    // ─── Board Posts ────────────────────────────────────────────────────────
    public List<Map<String, Object>> getBoardPosts(int boardId, int limit) {
        try (var ps = conn.prepareStatement(
                "SELECT id, author, subject, created_at FROM board_posts WHERE board_id = ? ORDER BY id DESC LIMIT ?")) {
            ps.setInt(1, boardId);
            ps.setInt(2, limit);
            return resultSetToList(ps.executeQuery());
        } catch (SQLException e) {
            return List.of();
        }
    }

    public Map<String, Object> getBoardPost(int postId) {
        try (var ps = conn.prepareStatement("SELECT * FROM board_posts WHERE id = ?")) {
            ps.setInt(1, postId);
            var rs = ps.executeQuery();
            return rs.next() ? resultSetToMap(rs) : null;
        } catch (SQLException e) {
            return null;
        }
    }

    public int createBoardPost(int boardId, String author, String subject, String body) {
        try (var ps = conn.prepareStatement("INSERT INTO board_posts (board_id,author,subject,body) VALUES (?,?,?,?)",
                Statement.RETURN_GENERATED_KEYS)) {
            ps.setInt(1, boardId);
            ps.setString(2, author);
            ps.setString(3, subject);
            ps.setString(4, body);
            ps.executeUpdate();
            var rs = ps.getGeneratedKeys();
            return rs.next() ? rs.getInt(1) : -1;
        } catch (SQLException e) {
            return -1;
        }
    }

    public boolean deleteBoardPost(int postId, String author) {
        try {
            PreparedStatement ps;
            if (author != null) {
                ps = conn.prepareStatement("DELETE FROM board_posts WHERE id = ? AND author = ?");
                ps.setInt(1, postId);
                ps.setString(2, author);
            } else {
                ps = conn.prepareStatement("DELETE FROM board_posts WHERE id = ?");
                ps.setInt(1, postId);
            }
            boolean result = ps.executeUpdate() > 0;
            ps.close();
            return result;
        } catch (SQLException e) {
            return false;
        }
    }

    public void close() {
        try {
            conn.close();
        } catch (SQLException ignored) {
        }
    }

    // ─── Helpers ────────────────────────────────────────────────────────────
    private List<Map<String, Object>> resultSetToList(ResultSet rs) throws SQLException {
        List<Map<String, Object>> list = new ArrayList<>();
        var meta = rs.getMetaData();
        int cols = meta.getColumnCount();
        while (rs.next()) {
            Map<String, Object> row = new HashMap<>();
            for (int i = 1; i <= cols; i++)
                row.put(meta.getColumnLabel(i), rs.getObject(i));
            list.add(row);
        }
        return list;
    }

    private Map<String, Object> resultSetToMap(ResultSet rs) throws SQLException {
        Map<String, Object> row = new HashMap<>();
        var meta = rs.getMetaData();
        int cols = meta.getColumnCount();
        for (int i = 1; i <= cols; i++)
            row.put(meta.getColumnLabel(i), rs.getObject(i));
        return row;
    }

    private static int getInt(Map<String, Object> m, String key) {
        Object v = m.get(key);
        if (v instanceof Number n)
            return n.intValue();
        return 0;
    }

    private static long getLong(Map<String, Object> m, String key) {
        Object v = m.get(key);
        if (v instanceof Number n)
            return n.longValue();
        return 0;
    }

    private static String getStr(Map<String, Object> m, String key) {
        Object v = m.get(key);
        return v != null ? v.toString() : "";
    }
}
