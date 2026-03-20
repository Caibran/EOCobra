import { Logger } from '../utils/Logger.js';
import Database from 'better-sqlite3';
import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * SQLite database wrapper for persistent account, character, and ban storage.
 * Schema is auto-created on first run.
 */
export class DB {
    private db: Database.Database;

    constructor(dbPath: string) {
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

    private createSchema(): void {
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
        const charCols = (this.db.pragma('table_info(characters)') as any[]).map((c: any) => c.name);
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

    accountExists(username: string): boolean {
        const row = this.db.prepare('SELECT 1 FROM accounts WHERE username = ?').get(username);
        return !!row;
    }

    createAccount(username: string, password: string, salt: string, fullname: string, location: string, email: string, computer: string, hdid: string): number {
        const result = this.db.prepare(
            `INSERT INTO accounts (username, password, salt, fullname, location, email, computer, hdid)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(username, password, salt, fullname, location, email, computer, hdid);
        return result.lastInsertRowid as number;
    }

    getAccount(username: string): { id: number; username: string; password: string; salt: string } | undefined {
        return this.db.prepare('SELECT id, username, password, salt FROM accounts WHERE username = ?').get(username) as any;
    }

    updatePassword(username: string, newPassword: string): void {
        this.db.prepare('UPDATE accounts SET password = ? WHERE username = ?').run(newPassword, username);
    }

    updateLastLogin(username: string): void {
        this.db.prepare("UPDATE accounts SET last_login = datetime('now') WHERE username = ?").run(username);
    }

    // ─── Characters ────────────────────────────────────────────────────────────

    characterExists(name: string): boolean {
        const row = this.db.prepare('SELECT 1 FROM characters WHERE name = ?').get(name);
        return !!row;
    }

    getCharactersByAccount(accountId: number): CharacterRow[] {
        return this.db.prepare('SELECT * FROM characters WHERE account_id = ? ORDER BY id').all(accountId) as CharacterRow[];
    }

    getCharacter(id: number): CharacterRow | undefined {
        return this.db.prepare('SELECT * FROM characters WHERE id = ?').get(id) as CharacterRow | undefined;
    }

    getCharacterByName(name: string): CharacterRow | undefined {
        return this.db.prepare('SELECT * FROM characters WHERE name = ?').get(name) as CharacterRow | undefined;
    }

    createCharacter(accountId: number, name: string, gender: number, hairstyle: number, haircolor: number, race: number, defaultMap: number, defaultX: number, defaultY: number): number {
        const result = this.db.prepare(
            `INSERT INTO characters (account_id, name, gender, hairstyle, haircolor, race, map_id, x, y)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(accountId, name, gender, hairstyle, haircolor, race, defaultMap, defaultX, defaultY);
        return result.lastInsertRowid as number;
    }

    deleteCharacter(id: number, accountId: number): boolean {
        const result = this.db.prepare('DELETE FROM characters WHERE id = ? AND account_id = ?').run(id, accountId);
        return result.changes > 0;
    }

    saveCharacter(char: CharacterRow): void {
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
    `).run(
            char.level, char.exp, char.map_id, char.x, char.y, char.direction,
            char.hp, char.max_hp, char.tp, char.max_tp,
            char.str, char.intl, char.wis, char.agi, char.con, char.cha,
            char.statpoints, char.skillpoints, char.karma, char.usage,
            char.sitting, char.hidden, char.title, char.partner,
            char.guild_name, char.guild_rank, char.guild_tag, char.guild_rank_num, char.class_id,
            char.goldbank, char.bankmax, char.home, char.fiance,
            char.id
        );
    }

    // ─── Inventory ─────────────────────────────────────────────────────────────

    getInventory(characterId: number): Array<{ item_id: number; amount: number }> {
        return this.db.prepare('SELECT item_id, amount FROM inventory WHERE character_id = ?').all(characterId) as any[];
    }

    setInventoryItem(characterId: number, itemId: number, amount: number): void {
        if (amount <= 0) {
            this.db.prepare('DELETE FROM inventory WHERE character_id = ? AND item_id = ?').run(characterId, itemId);
        } else {
            this.db.prepare(
                `INSERT INTO inventory (character_id, item_id, amount) VALUES (?, ?, ?)
         ON CONFLICT(character_id, item_id) DO UPDATE SET amount = ?`
            ).run(characterId, itemId, amount, amount);
        }
    }

    // ─── Spells ────────────────────────────────────────────────────────────────

    getSpells(characterId: number): Array<{ spell_id: number; level: number }> {
        return this.db.prepare('SELECT spell_id, level FROM spells WHERE character_id = ?').all(characterId) as any[];
    }

    setSpell(characterId: number, spellId: number, level: number): void {
        if (level <= 0) {
            this.db.prepare('DELETE FROM spells WHERE character_id = ? AND spell_id = ?').run(characterId, spellId);
        } else {
            this.db.prepare(
                `INSERT INTO spells (character_id, spell_id, level) VALUES (?, ?, ?)
         ON CONFLICT(character_id, spell_id) DO UPDATE SET level = ?`
            ).run(characterId, spellId, level, level);
        }
    }

    // ─── Paperdoll ─────────────────────────────────────────────────────────────

    getPaperdoll(characterId: number): number[] {
        const rows = this.db.prepare(
            'SELECT slot, item_id FROM paperdoll WHERE character_id = ? ORDER BY slot'
        ).all(characterId) as Array<{ slot: number; item_id: number }>;
        const paperdoll = new Array(15).fill(0);
        for (const row of rows) {
            paperdoll[row.slot] = row.item_id;
        }
        return paperdoll;
    }

    setPaperdollSlot(characterId: number, slot: number, itemId: number): void {
        if (itemId <= 0) {
            this.db.prepare('DELETE FROM paperdoll WHERE character_id = ? AND slot = ?').run(characterId, slot);
        } else {
            this.db.prepare(
                `INSERT INTO paperdoll (character_id, slot, item_id) VALUES (?, ?, ?)
         ON CONFLICT(character_id, slot) DO UPDATE SET item_id = ?`
            ).run(characterId, slot, itemId, itemId);
        }
    }

    // ─── Bans ──────────────────────────────────────────────────────────────────

    checkBan(ip?: string, hdid?: number): { expires: number } | undefined {
        const now = Math.floor(Date.now() / 1000);
        if (ip) {
            const row = this.db.prepare(
                'SELECT expires FROM bans WHERE ip = ? AND (expires = 0 OR expires > ?)'
            ).get(ip, now) as any;
            if (row) return row;
        }
        if (hdid) {
            const row = this.db.prepare(
                'SELECT expires FROM bans WHERE hdid = ? AND (expires = 0 OR expires > ?)'
            ).get(hdid, now) as any;
            if (row) return row;
        }
        return undefined;
    }

    addBan(ip: string | null, hdid: number | null, username: string | null, reason: string, durationMinutes: number): void {
        const expires = durationMinutes === 0 ? 0 : Math.floor(Date.now() / 1000) + durationMinutes * 60;
        this.db.prepare(
            'INSERT INTO bans (ip, hdid, username, reason, expires) VALUES (?, ?, ?, ?, ?)'
        ).run(ip, hdid, username, reason, expires);
    }

    // ─── Guilds ────────────────────────────────────────────────────────────────

    createGuild(tag: string, name: string, createdBy: string): void {
        this.db.prepare(
            `INSERT INTO guilds (tag, name, created_by) VALUES (?, ?, ?)`
        ).run(tag, name, createdBy);
        this.db.prepare(
            `INSERT INTO guild_members (guild_tag, character_name, rank) VALUES (?, ?, 0)`
        ).run(tag, createdBy);
    }

    getGuild(tag: string): { tag: string; name: string; description: string; ranks: string[]; bank: number } | undefined {
        const row = this.db.prepare('SELECT * FROM guilds WHERE tag = ?').get(tag) as any;
        if (!row) return undefined;
        return {
            tag: row.tag,
            name: row.name,
            description: row.description,
            ranks: (row.ranks || '').split(','),
            bank: row.bank,
        };
    }

    deleteGuild(tag: string): void {
        this.db.prepare('DELETE FROM guild_members WHERE guild_tag = ?').run(tag);
        this.db.prepare('DELETE FROM guilds WHERE tag = ?').run(tag);
    }

    addGuildMember(tag: string, name: string, rank: number): void {
        this.db.prepare(
            `INSERT OR REPLACE INTO guild_members (guild_tag, character_name, rank) VALUES (?, ?, ?)`
        ).run(tag, name, rank);
    }

    removeGuildMember(tag: string, name: string): void {
        this.db.prepare('DELETE FROM guild_members WHERE guild_tag = ? AND character_name = ?').run(tag, name);
    }

    getGuildMembers(tag: string): { name: string; rank: number }[] {
        return this.db.prepare(
            'SELECT character_name as name, rank FROM guild_members WHERE guild_tag = ? ORDER BY rank'
        ).all(tag) as any[];
    }

    getGuildMember(tag: string, name: string): { name: string; rank: number } | undefined {
        return this.db.prepare(
            'SELECT character_name as name, rank FROM guild_members WHERE guild_tag = ? AND character_name = ? COLLATE NOCASE'
        ).get(tag, name) as any;
    }

    setGuildMemberRank(tag: string, name: string, rank: number): void {
        this.db.prepare(
            'UPDATE guild_members SET rank = ? WHERE guild_tag = ? AND character_name = ? COLLATE NOCASE'
        ).run(rank, tag, name);
    }

    updateGuildDescription(tag: string, description: string): void {
        this.db.prepare('UPDATE guilds SET description = ? WHERE tag = ?').run(description, tag);
    }

    updateGuildRanks(tag: string, ranks: string[]): void {
        this.db.prepare('UPDATE guilds SET ranks = ? WHERE tag = ?').run(ranks.join(','), tag);
    }

    depositGuildBank(tag: string, amount: number): void {
        this.db.prepare('UPDATE guilds SET bank = bank + ? WHERE tag = ?').run(amount, tag);
    }

    updateCharacterGuild(charId: number, tag: string, name: string, rank: string, rankNum: number): void {
        this.db.prepare(
            'UPDATE characters SET guild_tag = ?, guild_name = ?, guild_rank = ?, guild_rank_num = ? WHERE id = ?'
        ).run(tag, name, rank, rankNum, charId);
    }

    searchGuilds(query: string): { tag: string; name: string }[] {
        return this.db.prepare(
            'SELECT tag, name FROM guilds WHERE name LIKE ? OR tag LIKE ? LIMIT 10'
        ).all(`%${query}%`, `%${query}%`) as any[];
    }

    countAccounts(): number {
        const row = this.db.prepare('SELECT COUNT(*) as n FROM accounts').get() as any;
        return row?.n || 0;
    }

    countCharacters(): number {
        const row = this.db.prepare('SELECT COUNT(*) as n FROM characters').get() as any;
        return row?.n || 0;
    }

    countGuilds(): number {
        const row = this.db.prepare('SELECT COUNT(*) as n FROM guilds').get() as any;
        return row?.n || 0;
    }

    // ─── Admin ──────────────────────────────────────────────────────────────────

    /**
     * Count how many characters have admin > 0. Used for FirstCharacterAdmin.
     */
    getAdminCount(): number {
        const row = this.db.prepare('SELECT COUNT(*) as cnt FROM characters WHERE admin > 0').get() as any;
        return row?.cnt || 0;
    }

    /**
     * Set a character's admin level.
     */
    setCharacterAdmin(charId: number, adminLevel: number): void {
        this.db.prepare('UPDATE characters SET admin = ? WHERE id = ?').run(adminLevel, charId);
    }

    // ─── Bank / Locker ──────────────────────────────────────────────────────────

    setGoldbank(characterId: number, amount: number): void {
        this.db.prepare('UPDATE characters SET goldbank = ? WHERE id = ?').run(amount, characterId);
    }

    getBankItems(characterId: number): Array<{ item_id: number; amount: number }> {
        return this.db.prepare('SELECT item_id, amount FROM bank_items WHERE character_id = ?').all(characterId) as any[];
    }

    setBankItem(characterId: number, itemId: number, amount: number): void {
        if (amount <= 0) {
            this.db.prepare('DELETE FROM bank_items WHERE character_id = ? AND item_id = ?').run(characterId, itemId);
        } else {
            this.db.prepare(
                `INSERT INTO bank_items (character_id, item_id, amount) VALUES (?, ?, ?)
         ON CONFLICT(character_id, item_id) DO UPDATE SET amount = ?`
            ).run(characterId, itemId, amount, amount);
        }
    }

    setBankmax(characterId: number, bankmax: number): void {
        this.db.prepare('UPDATE characters SET bankmax = ? WHERE id = ?').run(bankmax, characterId);
    }

    // ─── Character Appearance ───────────────────────────────────────────────────

    setCharacterLook(characterId: number, hairstyle: number, haircolor: number): void {
        this.db.prepare('UPDATE characters SET hairstyle = ?, haircolor = ? WHERE id = ?').run(hairstyle, haircolor, characterId);
    }

    setCharacterPartner(characterId: number, partner: string): void {
        this.db.prepare('UPDATE characters SET partner = ? WHERE id = ?').run(partner, characterId);
    }

    setCharacterHome(characterId: number, home: string): void {
        this.db.prepare('UPDATE characters SET home = ? WHERE id = ?').run(home, characterId);
    }

    setCharacterFiance(characterId: number, fiance: string): void {
        this.db.prepare('UPDATE characters SET fiance = ? WHERE id = ?').run(fiance, characterId);
    }

    // ─── Board Posts ────────────────────────────────────────────────────────────

    getBoardPosts(boardId: number, limit: number = 20): Array<{ id: number; author: string; subject: string; created_at: string }> {
        return this.db.prepare(
            'SELECT id, author, subject, created_at FROM board_posts WHERE board_id = ? ORDER BY id DESC LIMIT ?'
        ).all(boardId, limit) as any[];
    }

    getBoardPost(postId: number): { id: number; board_id: number; author: string; subject: string; body: string; created_at: string } | undefined {
        return this.db.prepare('SELECT * FROM board_posts WHERE id = ?').get(postId) as any;
    }

    createBoardPost(boardId: number, author: string, subject: string, body: string): number {
        const result = this.db.prepare(
            'INSERT INTO board_posts (board_id, author, subject, body) VALUES (?, ?, ?, ?)'
        ).run(boardId, author, subject, body);
        return Number(result.lastInsertRowid);
    }

    deleteBoardPost(postId: number, author?: string): boolean {
        let result;
        if (author) {
            result = this.db.prepare('DELETE FROM board_posts WHERE id = ? AND author = ?').run(postId, author);
        } else {
            result = this.db.prepare('DELETE FROM board_posts WHERE id = ?').run(postId);
        }
        return result.changes > 0;
    }

    // ─── Cleanup ───────────────────────────────────────────────────────────────

    close(): void {
        this.db.close();
    }
}

/**
 * Character row type matching the SQLite schema.
 */
export interface CharacterRow {
    id: number;
    account_id: number;
    name: string;
    level: number;
    exp: number;
    gender: number;
    hairstyle: number;
    haircolor: number;
    race: number;
    admin: number;
    class_id: number;
    map_id: number;
    x: number;
    y: number;
    direction: number;
    hp: number;
    max_hp: number;
    tp: number;
    max_tp: number;
    str: number;
    intl: number;
    wis: number;
    agi: number;
    con: number;
    cha: number;
    statpoints: number;
    skillpoints: number;
    karma: number;
    usage: number;
    sitting: number;
    hidden: number;
    title: string;
    partner: string;
    guild_name: string;
    guild_rank: string;
    guild_tag: string;
    guild_rank_num: number;
    goldbank: number;
    bankmax: number;
    home: string;
    fiance: string;
    created_at: string;
}
