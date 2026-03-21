import Database from 'better-sqlite3';
import * as fs from 'node:fs';
import * as path from 'node:path';
/**
 * SQLite database wrapper for persistent account, character, and ban storage.
 * Schema is auto-created on first run.
 */
export class DB {
    db;
    constructor(dbPath) {
        // Ensure directory exists
        const dir = path.dirname(dbPath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        this.db = new Database(dbPath);
        this.db.pragma('journal_mode = WAL');
        this.db.pragma('foreign_keys = ON');
        this.createSchema();
    }
    // ─── Schema ────────────────────────────────────────────────────────────────
    createSchema() {
        this.db.exec(`
      CREATE TABLE IF NOT EXISTS accounts (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        username    TEXT    NOT NULL UNIQUE COLLATE NOCASE,
        password    TEXT    NOT NULL,
        salt        TEXT    NOT NULL DEFAULT 'eocobra',
        fullname    TEXT    NOT NULL DEFAULT '',
        location    TEXT    NOT NULL DEFAULT '',
        email       TEXT    NOT NULL DEFAULT '',
        computer    TEXT    NOT NULL DEFAULT '',
        hdid        TEXT    NOT NULL DEFAULT '',
        created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
        last_login  TEXT
      );

      CREATE TABLE IF NOT EXISTS characters (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id  INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        name        TEXT    NOT NULL UNIQUE COLLATE NOCASE,
        level       INTEGER NOT NULL DEFAULT 1,
        exp         INTEGER NOT NULL DEFAULT 0,
        gender      INTEGER NOT NULL DEFAULT 0,
        hairstyle   INTEGER NOT NULL DEFAULT 1,
        haircolor   INTEGER NOT NULL DEFAULT 0,
        race        INTEGER NOT NULL DEFAULT 0,
        admin       INTEGER NOT NULL DEFAULT 0,
        class_id    INTEGER NOT NULL DEFAULT 0,
        map_id      INTEGER NOT NULL DEFAULT 192,
        x           INTEGER NOT NULL DEFAULT 7,
        y           INTEGER NOT NULL DEFAULT 6,
        direction   INTEGER NOT NULL DEFAULT 2,
        hp          INTEGER NOT NULL DEFAULT 100,
        max_hp      INTEGER NOT NULL DEFAULT 100,
        tp          INTEGER NOT NULL DEFAULT 50,
        max_tp      INTEGER NOT NULL DEFAULT 50,
        str         INTEGER NOT NULL DEFAULT 0,
        intl        INTEGER NOT NULL DEFAULT 0,
        wis         INTEGER NOT NULL DEFAULT 0,
        agi         INTEGER NOT NULL DEFAULT 0,
        con         INTEGER NOT NULL DEFAULT 0,
        cha         INTEGER NOT NULL DEFAULT 0,
        statpoints  INTEGER NOT NULL DEFAULT 0,
        skillpoints INTEGER NOT NULL DEFAULT 0,
        karma       INTEGER NOT NULL DEFAULT 1000,
        usage       INTEGER NOT NULL DEFAULT 0,
        sitting     INTEGER NOT NULL DEFAULT 0,
        hidden      INTEGER NOT NULL DEFAULT 0,
        title       TEXT    NOT NULL DEFAULT '',
        partner     TEXT    NOT NULL DEFAULT '',
        guild_name  TEXT    NOT NULL DEFAULT '',
        guild_rank  TEXT    NOT NULL DEFAULT '',
        guild_tag   TEXT    NOT NULL DEFAULT '   ',
        guild_rank_num INTEGER NOT NULL DEFAULT 0,
        created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS inventory (
        character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
        item_id      INTEGER NOT NULL,
        amount       INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (character_id, item_id)
      );

      CREATE TABLE IF NOT EXISTS spells (
        character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
        spell_id     INTEGER NOT NULL,
        level        INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (character_id, spell_id)
      );

      CREATE TABLE IF NOT EXISTS paperdoll (
        character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
        slot         INTEGER NOT NULL,
        item_id      INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (character_id, slot)
      );

      CREATE TABLE IF NOT EXISTS bans (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        ip          TEXT,
        hdid        INTEGER,
        username    TEXT,
        reason      TEXT    NOT NULL DEFAULT '',
        expires     INTEGER NOT NULL DEFAULT 0,
        created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS guilds (
        tag         TEXT    PRIMARY KEY COLLATE NOCASE,
        name        TEXT    NOT NULL UNIQUE COLLATE NOCASE,
        description TEXT    NOT NULL DEFAULT '',
        ranks       TEXT    NOT NULL DEFAULT 'Leader,Co-Leader,Officer,Veteran,Member,New,,,',
        bank        INTEGER NOT NULL DEFAULT 0,
        created_by  TEXT    NOT NULL DEFAULT '',
        created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS guild_members (
        guild_tag     TEXT    NOT NULL REFERENCES guilds(tag) ON DELETE CASCADE,
        character_name TEXT   NOT NULL COLLATE NOCASE,
        rank          INTEGER NOT NULL DEFAULT 9,
        PRIMARY KEY (guild_tag, character_name)
      );

      CREATE INDEX IF NOT EXISTS idx_characters_account ON characters(account_id);
      CREATE INDEX IF NOT EXISTS idx_characters_name ON characters(name);
      CREATE INDEX IF NOT EXISTS idx_bans_ip ON bans(ip);
      CREATE INDEX IF NOT EXISTS idx_bans_hdid ON bans(hdid);
      CREATE INDEX IF NOT EXISTS idx_guild_members ON guild_members(guild_tag);

      CREATE TABLE IF NOT EXISTS bank_items (
        character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
        item_id      INTEGER NOT NULL,
        amount       INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (character_id, item_id)
      );

      CREATE TABLE IF NOT EXISTS board_posts (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        board_id      INTEGER NOT NULL,
        author        TEXT    NOT NULL,
        subject       TEXT    NOT NULL,
        body          TEXT    NOT NULL DEFAULT '',
        created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_board_posts ON board_posts(board_id);
    `);
        // ── Schema migrations — add columns if they don't exist ──
        const charCols = this.db.pragma('table_info(characters)').map((c) => c.name);
        if (!charCols.includes('goldbank'))
            this.db.exec('ALTER TABLE characters ADD COLUMN goldbank INTEGER NOT NULL DEFAULT 0');
        if (!charCols.includes('bankmax'))
            this.db.exec('ALTER TABLE characters ADD COLUMN bankmax INTEGER NOT NULL DEFAULT 0');
        if (!charCols.includes('home'))
            this.db.exec("ALTER TABLE characters ADD COLUMN home TEXT NOT NULL DEFAULT ''");
        if (!charCols.includes('fiance'))
            this.db.exec("ALTER TABLE characters ADD COLUMN fiance TEXT NOT NULL DEFAULT ''");
    }
    // ─── Accounts ──────────────────────────────────────────────────────────────
    accountExists(username) {
        const row = this.db.prepare('SELECT 1 FROM accounts WHERE username = ?').get(username);
        return !!row;
    }
    createAccount(username, password, salt, fullname, location, email, computer, hdid) {
        const result = this.db.prepare(`INSERT INTO accounts (username, password, salt, fullname, location, email, computer, hdid)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(username, password, salt, fullname, location, email, computer, hdid);
        return result.lastInsertRowid;
    }
    getAccount(username) {
        return this.db.prepare('SELECT id, username, password, salt FROM accounts WHERE username = ?').get(username);
    }
    updatePassword(username, newPassword) {
        this.db.prepare('UPDATE accounts SET password = ? WHERE username = ?').run(newPassword, username);
    }
    updateLastLogin(username) {
        this.db.prepare("UPDATE accounts SET last_login = datetime('now') WHERE username = ?").run(username);
    }
    // ─── Characters ────────────────────────────────────────────────────────────
    characterExists(name) {
        const row = this.db.prepare('SELECT 1 FROM characters WHERE name = ?').get(name);
        return !!row;
    }
    getCharactersByAccount(accountId) {
        return this.db.prepare('SELECT * FROM characters WHERE account_id = ? ORDER BY id').all(accountId);
    }
    getCharacter(id) {
        return this.db.prepare('SELECT * FROM characters WHERE id = ?').get(id);
    }
    getCharacterByName(name) {
        return this.db.prepare('SELECT * FROM characters WHERE name = ?').get(name);
    }
    createCharacter(accountId, name, gender, hairstyle, haircolor, race, defaultMap, defaultX, defaultY) {
        const result = this.db.prepare(`INSERT INTO characters (account_id, name, gender, hairstyle, haircolor, race, map_id, x, y)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(accountId, name, gender, hairstyle, haircolor, race, defaultMap, defaultX, defaultY);
        return result.lastInsertRowid;
    }
    deleteCharacter(id, accountId) {
        const result = this.db.prepare('DELETE FROM characters WHERE id = ? AND account_id = ?').run(id, accountId);
        return result.changes > 0;
    }
    saveCharacter(char) {
        this.db.prepare(`
      UPDATE characters SET
        level=?, exp=?, map_id=?, x=?, y=?, direction=?,
        hp=?, max_hp=?, tp=?, max_tp=?,
        str=?, intl=?, wis=?, agi=?, con=?, cha=?,
        statpoints=?, skillpoints=?, karma=?, usage=?,
        sitting=?, hidden=?, title=?, partner=?,
        guild_name=?, guild_rank=?, guild_tag=?, guild_rank_num=?, class_id=?,
        goldbank=?, bankmax=?, home=?, fiance=?
      WHERE id = ?
    `).run(char.level, char.exp, char.map_id, char.x, char.y, char.direction, char.hp, char.max_hp, char.tp, char.max_tp, char.str, char.intl, char.wis, char.agi, char.con, char.cha, char.statpoints, char.skillpoints, char.karma, char.usage, char.sitting, char.hidden, char.title, char.partner, char.guild_name, char.guild_rank, char.guild_tag, char.guild_rank_num, char.class_id, char.goldbank, char.bankmax, char.home, char.fiance, char.id);
    }
    // ─── Inventory ─────────────────────────────────────────────────────────────
    getInventory(characterId) {
        return this.db.prepare('SELECT item_id, amount FROM inventory WHERE character_id = ?').all(characterId);
    }
    setInventoryItem(characterId, itemId, amount) {
        if (amount <= 0) {
            this.db.prepare('DELETE FROM inventory WHERE character_id = ? AND item_id = ?').run(characterId, itemId);
        }
        else {
            this.db.prepare(`INSERT INTO inventory (character_id, item_id, amount) VALUES (?, ?, ?)
         ON CONFLICT(character_id, item_id) DO UPDATE SET amount = ?`).run(characterId, itemId, amount, amount);
        }
    }
    // ─── Spells ────────────────────────────────────────────────────────────────
    getSpells(characterId) {
        return this.db.prepare('SELECT spell_id, level FROM spells WHERE character_id = ?').all(characterId);
    }
    setSpell(characterId, spellId, level) {
        if (level <= 0) {
            this.db.prepare('DELETE FROM spells WHERE character_id = ? AND spell_id = ?').run(characterId, spellId);
        }
        else {
            this.db.prepare(`INSERT INTO spells (character_id, spell_id, level) VALUES (?, ?, ?)
         ON CONFLICT(character_id, spell_id) DO UPDATE SET level = ?`).run(characterId, spellId, level, level);
        }
    }
    // ─── Paperdoll ─────────────────────────────────────────────────────────────
    getPaperdoll(characterId) {
        const rows = this.db.prepare('SELECT slot, item_id FROM paperdoll WHERE character_id = ? ORDER BY slot').all(characterId);
        const paperdoll = new Array(15).fill(0);
        for (const row of rows) {
            paperdoll[row.slot] = row.item_id;
        }
        return paperdoll;
    }
    setPaperdollSlot(characterId, slot, itemId) {
        if (itemId <= 0) {
            this.db.prepare('DELETE FROM paperdoll WHERE character_id = ? AND slot = ?').run(characterId, slot);
        }
        else {
            this.db.prepare(`INSERT INTO paperdoll (character_id, slot, item_id) VALUES (?, ?, ?)
         ON CONFLICT(character_id, slot) DO UPDATE SET item_id = ?`).run(characterId, slot, itemId, itemId);
        }
    }
    // ─── Bans ──────────────────────────────────────────────────────────────────
    checkBan(ip, hdid) {
        const now = Math.floor(Date.now() / 1000);
        if (ip) {
            const row = this.db.prepare('SELECT expires FROM bans WHERE ip = ? AND (expires = 0 OR expires > ?)').get(ip, now);
            if (row)
                return row;
        }
        if (hdid) {
            const row = this.db.prepare('SELECT expires FROM bans WHERE hdid = ? AND (expires = 0 OR expires > ?)').get(hdid, now);
            if (row)
                return row;
        }
        return undefined;
    }
    addBan(ip, hdid, username, reason, durationMinutes) {
        const expires = durationMinutes === 0 ? 0 : Math.floor(Date.now() / 1000) + durationMinutes * 60;
        this.db.prepare('INSERT INTO bans (ip, hdid, username, reason, expires) VALUES (?, ?, ?, ?, ?)').run(ip, hdid, username, reason, expires);
    }
    // ─── Guilds ────────────────────────────────────────────────────────────────
    createGuild(tag, name, createdBy) {
        this.db.prepare(`INSERT INTO guilds (tag, name, created_by) VALUES (?, ?, ?)`).run(tag, name, createdBy);
        this.db.prepare(`INSERT INTO guild_members (guild_tag, character_name, rank) VALUES (?, ?, 0)`).run(tag, createdBy);
    }
    getGuild(tag) {
        const row = this.db.prepare('SELECT * FROM guilds WHERE tag = ?').get(tag);
        if (!row)
            return undefined;
        return {
            tag: row.tag,
            name: row.name,
            description: row.description,
            ranks: (row.ranks || '').split(','),
            bank: row.bank,
        };
    }
    deleteGuild(tag) {
        this.db.prepare('DELETE FROM guild_members WHERE guild_tag = ?').run(tag);
        this.db.prepare('DELETE FROM guilds WHERE tag = ?').run(tag);
    }
    addGuildMember(tag, name, rank) {
        this.db.prepare(`INSERT OR REPLACE INTO guild_members (guild_tag, character_name, rank) VALUES (?, ?, ?)`).run(tag, name, rank);
    }
    removeGuildMember(tag, name) {
        this.db.prepare('DELETE FROM guild_members WHERE guild_tag = ? AND character_name = ?').run(tag, name);
    }
    getGuildMembers(tag) {
        return this.db.prepare('SELECT character_name as name, rank FROM guild_members WHERE guild_tag = ? ORDER BY rank').all(tag);
    }
    getGuildMember(tag, name) {
        return this.db.prepare('SELECT character_name as name, rank FROM guild_members WHERE guild_tag = ? AND character_name = ? COLLATE NOCASE').get(tag, name);
    }
    setGuildMemberRank(tag, name, rank) {
        this.db.prepare('UPDATE guild_members SET rank = ? WHERE guild_tag = ? AND character_name = ? COLLATE NOCASE').run(rank, tag, name);
    }
    updateGuildDescription(tag, description) {
        this.db.prepare('UPDATE guilds SET description = ? WHERE tag = ?').run(description, tag);
    }
    updateGuildRanks(tag, ranks) {
        this.db.prepare('UPDATE guilds SET ranks = ? WHERE tag = ?').run(ranks.join(','), tag);
    }
    depositGuildBank(tag, amount) {
        this.db.prepare('UPDATE guilds SET bank = bank + ? WHERE tag = ?').run(amount, tag);
    }
    updateCharacterGuild(charId, tag, name, rank, rankNum) {
        this.db.prepare('UPDATE characters SET guild_tag = ?, guild_name = ?, guild_rank = ?, guild_rank_num = ? WHERE id = ?').run(tag, name, rank, rankNum, charId);
    }
    searchGuilds(query) {
        return this.db.prepare('SELECT tag, name FROM guilds WHERE name LIKE ? OR tag LIKE ? LIMIT 10').all(`%${query}%`, `%${query}%`);
    }
    countAccounts() {
        const row = this.db.prepare('SELECT COUNT(*) as n FROM accounts').get();
        return row?.n || 0;
    }
    countCharacters() {
        const row = this.db.prepare('SELECT COUNT(*) as n FROM characters').get();
        return row?.n || 0;
    }
    countGuilds() {
        const row = this.db.prepare('SELECT COUNT(*) as n FROM guilds').get();
        return row?.n || 0;
    }
    // ─── Admin ──────────────────────────────────────────────────────────────────
    /**
     * Count how many characters have admin > 0. Used for FirstCharacterAdmin.
     */
    getAdminCount() {
        const row = this.db.prepare('SELECT COUNT(*) as cnt FROM characters WHERE admin > 0').get();
        return row?.cnt || 0;
    }
    /**
     * Set a character's admin level.
     */
    setCharacterAdmin(charId, adminLevel) {
        this.db.prepare('UPDATE characters SET admin = ? WHERE id = ?').run(adminLevel, charId);
    }
    // ─── Bank / Locker ──────────────────────────────────────────────────────────
    setGoldbank(characterId, amount) {
        this.db.prepare('UPDATE characters SET goldbank = ? WHERE id = ?').run(amount, characterId);
    }
    getBankItems(characterId) {
        return this.db.prepare('SELECT item_id, amount FROM bank_items WHERE character_id = ?').all(characterId);
    }
    setBankItem(characterId, itemId, amount) {
        if (amount <= 0) {
            this.db.prepare('DELETE FROM bank_items WHERE character_id = ? AND item_id = ?').run(characterId, itemId);
        }
        else {
            this.db.prepare(`INSERT INTO bank_items (character_id, item_id, amount) VALUES (?, ?, ?)
         ON CONFLICT(character_id, item_id) DO UPDATE SET amount = ?`).run(characterId, itemId, amount, amount);
        }
    }
    setBankmax(characterId, bankmax) {
        this.db.prepare('UPDATE characters SET bankmax = ? WHERE id = ?').run(bankmax, characterId);
    }
    // ─── Character Appearance ───────────────────────────────────────────────────
    setCharacterLook(characterId, hairstyle, haircolor) {
        this.db.prepare('UPDATE characters SET hairstyle = ?, haircolor = ? WHERE id = ?').run(hairstyle, haircolor, characterId);
    }
    setCharacterPartner(characterId, partner) {
        this.db.prepare('UPDATE characters SET partner = ? WHERE id = ?').run(partner, characterId);
    }
    setCharacterHome(characterId, home) {
        this.db.prepare('UPDATE characters SET home = ? WHERE id = ?').run(home, characterId);
    }
    setCharacterFiance(characterId, fiance) {
        this.db.prepare('UPDATE characters SET fiance = ? WHERE id = ?').run(fiance, characterId);
    }
    // ─── Board Posts ────────────────────────────────────────────────────────────
    getBoardPosts(boardId, limit = 20) {
        return this.db.prepare('SELECT id, author, subject, created_at FROM board_posts WHERE board_id = ? ORDER BY id DESC LIMIT ?').all(boardId, limit);
    }
    getBoardPost(postId) {
        return this.db.prepare('SELECT * FROM board_posts WHERE id = ?').get(postId);
    }
    createBoardPost(boardId, author, subject, body) {
        const result = this.db.prepare('INSERT INTO board_posts (board_id, author, subject, body) VALUES (?, ?, ?, ?)').run(boardId, author, subject, body);
        return Number(result.lastInsertRowid);
    }
    deleteBoardPost(postId, author) {
        let result;
        if (author) {
            result = this.db.prepare('DELETE FROM board_posts WHERE id = ? AND author = ?').run(postId, author);
        }
        else {
            result = this.db.prepare('DELETE FROM board_posts WHERE id = ?').run(postId);
        }
        return result.changes > 0;
    }
    // ─── Cleanup ───────────────────────────────────────────────────────────────
    close() {
        this.db.close();
    }
}
