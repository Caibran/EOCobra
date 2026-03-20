import { Logger } from '../utils/Logger.js';
import * as fs from 'node:fs';
import * as path from 'node:path';

// ── Type definitions for JSON configs ────────────────────────────────────────

export interface ShopTrade {
    itemId: number;
    buyPrice: number;
    sellPrice: number;
}

export interface ShopCraft {
    itemId: number;
    ingredients: { itemId: number; amount: number }[];
}

export interface ShopEntry {
    name: string;
    trades: ShopTrade[];
    crafts: ShopCraft[];
}

export interface DropEntry {
    itemId: number;
    minAmount: number;
    maxAmount: number;
    rate: number; // percent 0-100
}

export interface SkillLearn {
    spellId: number;
    cost: number;
    levelReq: number;
    classReq: number;
    spellReqs: number[];
    statReqs: { str: number; int: number; wis: number; agi: number; con: number; cha: number };
}

export interface SkillMasterEntry {
    name: string;
    learn: SkillLearn[];
}

export interface SpawnPoint {
    name: string;
    map: number;
    x: number;
    y: number;
    innkeeper?: number;
    sleepMap?: number;
    sleepX?: number;
    sleepY?: number;
}

export interface SpeechEntry {
    frequency: number; // seconds
    chance: number;     // 0-100
    phrases: string[];
}

export interface FormulasConfig {
    formulas: Record<string, string>;
    classStatBonus: Record<string, Record<string, string>>;
    expFormula: string;
    expLoss: number;
    spikeDamagePercent: number;
    criticalMultiplier: number;
    hitRateMin: number;
    hitRateMax: number;
}

export interface AdminConfig {
    firstCharacterAdmin: boolean;
    commands: Record<string, number>;
    privileges: Record<string, number>;
}

export interface RatesConfig {
    expRate: number; dropRate: number; mobRate: number; pkRate: number;
    criticalRate: number; criticalFirstHit: boolean; spawnRate: number;
    statPerLevel: number; skillPerLevel: number;
    recoverSpeed: number; npcRecoverSpeed: number;
    hpRecoverRate: number; sitHpRecoverRate: number;
    tpRecoverRate: number; sitTpRecoverRate: number; npcRecoverRate: number;
    spikeTime: number; spikeDamage: number;
    drainTime: number; drainHpDamage: number; drainTpDamage: number;
    quakeRate: number;
    [key: string]: any;
}

export interface LimitsConfig {
    maxBankGold: number; maxItem: number; maxDrop: number; maxChest: number;
    maxTile: number; maxMap: number; maxTrade: number;
    enforceWeight: number; maxWeight: number; maxLevel: number;
    maxExp: number; maxStat: number; maxSkillLevel: number; maxShopBuy: number;
}

export interface NpcConfig {
    chaseMode: number; chaseDistance: number; boredTimer: number;
    adjustMaxDam: number; respawnBossChildren: boolean;
    movementRate: number[]; spawnNpcSpeed: number;
}

export interface PkConfig {
    globalPK: boolean; pkExcludedMaps: number[];
    protectPlayerDrop: number; protectNPCDrop: number;
    protectPKDrop: number; protectDeathDrop: number; protectDeadPlayerDrop: number;
    dropProtection: boolean; antiSpeed: boolean;
    rangedDistance: number; itemDespawn: boolean;
    itemDespawnCheck: number; itemDespawnRate: number;
}

export interface GuildsConfig {
    guildPrice: number; recruitCost: number; minDeposit: number;
    maxNameLength: number; maxDescLength: number; maxRankLength: number;
    maxWidth: number; bankEnabled: boolean; createMembers: number;
    maxMembers: number; bankMax: number;
    showRecruiters: boolean; customRanks: boolean;
    editRank: number; kickRank: number; promoteRank: number;
    promoteSameRank: number; demoteRank: number; recruitRank: number;
    disbandRank: number; multipleFounders: boolean;
    announce: boolean; dateFormat: string;
    rankNames: string[];
}

export interface BoardsConfig {
    adminBoard: number; adminBoardLimit: number;
    maxPosts: number; maxUserPosts: number;
    maxRecentPosts: number; recentPostTime: number;
    maxSubjectLength: number; maxPostLength: number;
    datePosts: boolean;
}

export interface MiscConfig {
    startItems: any[]; startSpells: any[]; startEquipMale: number[]; startEquipFemale: number[];
    startMap: number; startX: number; startY: number;
    jailMap: number; jailX: number; jailY: number; unjailX: number; unjailY: number;
    welcomePacket: boolean; baseMinDamage: number; baseMaxDamage: number;
    baseDamageAtZero: boolean; silentMute: boolean;
    citizenSubscribeAnytime: boolean; citizenUnsubscribeAnywhere: boolean;
    innSleepCostBase: number; innSleepCostPerHP: number; innSleepCostPerTP: number;
    tradeAddQuantity: boolean; logReports: boolean; reportChatLogSize: number;
    useDutyAdmin: boolean; noInteractDefault: number; noInteractDefaultAdmin: number;
    clockMaxDelta: number;
    shareMode: number; partyShareMode: number; dropRateMode: number;
    rangedDistance: number; chatLength: number;
    ghostNPC: boolean; ghostArena: boolean; allowStats: boolean;
    limitDamage: boolean; deathRecover: number; deadly: boolean;
    jukeboxTimer: number; warpSuck: number; oldReports: boolean;
    evacuateSound: number; evacuateLength: number; evacuateStep: number; evacuateTick: number;
    useClassFormulas: boolean; useAdjustedStats: boolean;
    weddingRing: number; weddingMinLevel: number;
    weddingOutfitMale: number[]; weddingOutfitFemale: number[]; weddingMusic: number;
    defaultBanLength: number;
    itemDespawn: boolean; itemDespawnCheck: number; itemDespawnRate: number;
}

export interface ExtraConfig {
    ghostTimer: number; spellCastCooldown: number; maxSkills: number;
    maxCharacters: number; seeDistance: number; dropDistance: number;
    maxHairStyle: number; maxHairColor: number; maxSkin: number;
    createMinHairStyle: number; createMaxHairStyle: number;
    createMinHairColor: number; createMaxHairColor: number;
    createMinSkin: number; createMaxSkin: number;
    barberBase: number; barberStep: number;
    bankUpgradeBase: number; bankUpgradeStep: number;
    jukeboxSongs: number; jukeboxPrice: number;
    marriagePrice: number; divorcePrice: number; doorTimer: number;
    chatMaxWidth: number; accountMinLength: number; accountMaxLength: number;
    passwordMinLength: number; passwordMaxLength: number;
    limitAttack: number; muteLength: number;
    instrumentItems: number[];
    chestSlots: number; chestSpawnRandomization: number;
    maxBank: number; baseBankSize: number;
    bankSizeStep: number; maxBankUpgrades: number;
    packetRateFace: number; packetRateWalk: number; packetRateAttack: number;
    [key: string]: any;
}

export type LangStrings = Record<string, string>;

export interface ArenasConfig {
    arenas: Record<string, any>;
}

// ── Config Loader ────────────────────────────────────────────────────────────

/**
 * Loads all game JSON config files.
 * Replaces the etheos .ini config system with structured JSON.
 */
export class ConfigLoader {
    public shops: Map<number, ShopEntry> = new Map();
    public drops: Map<number, DropEntry[]> = new Map();
    public skills: Map<number, SkillMasterEntry> = new Map();
    public spawnPoints: Map<string, SpawnPoint> = new Map();
    public levelTiers: Map<number, string> = new Map();
    public speech: Map<number, SpeechEntry> = new Map();
    public formulas: FormulasConfig;
    public admin: AdminConfig;
    public rates: RatesConfig;
    public limits: LimitsConfig;
    public npcConfig: NpcConfig;
    public pk: PkConfig;
    public guilds: GuildsConfig;
    public boards: BoardsConfig;
    public misc: MiscConfig;
    public extra: ExtraConfig;
    public arenas: ArenasConfig;
    public lang: LangStrings;

    private configDir: string;

    constructor(configDir: string) {
        this.configDir = path.resolve(configDir);
        this.formulas = {
            formulas: {}, classStatBonus: {},
            expFormula: 'level * level * 100',
            expLoss: 0.05, spikeDamagePercent: 0.10,
            criticalMultiplier: 1.5, hitRateMin: 0.2, hitRateMax: 0.8,
        };
        this.admin = { firstCharacterAdmin: true, commands: {}, privileges: {} };
        this.rates = {
            expRate: 1.0, dropRate: 1.0, mobRate: 1.0, pkRate: 0.75,
            criticalRate: 0, criticalFirstHit: true, spawnRate: 1.0,
            statPerLevel: 3, skillPerLevel: 3,
            recoverSpeed: 90, npcRecoverSpeed: 105,
            hpRecoverRate: 0.10, sitHpRecoverRate: 0.20,
            tpRecoverRate: 0.10, sitTpRecoverRate: 0.20, npcRecoverRate: 0.10,
            spikeTime: 1.5, spikeDamage: 0.20,
            drainTime: 15, drainHpDamage: 0.20, drainTpDamage: 0.10,
            quakeRate: 5,
        };
        this.limits = {
            maxBankGold: 2000000000, maxItem: 2000000000, maxDrop: 10000000,
            maxChest: 10000000, maxTile: 50, maxMap: 1000, maxTrade: 2000000000,
            enforceWeight: 2, maxWeight: 250, maxLevel: 250,
            maxExp: 2000000000, maxStat: 10000, maxSkillLevel: 100, maxShopBuy: 4,
        };
        this.npcConfig = {
            chaseMode: 0, chaseDistance: 18, boredTimer: 30,
            adjustMaxDam: 3, respawnBossChildren: true,
            movementRate: [900, 600, 1300, 1900, 3700, 7500, 15000], spawnNpcSpeed: 0,
        };
        this.pk = {
            globalPK: false, pkExcludedMaps: [],
            protectPlayerDrop: 10, protectNPCDrop: 30,
            protectPKDrop: 60, protectDeathDrop: 300, protectDeadPlayerDrop: 30,
            dropProtection: true, antiSpeed: true,
            rangedDistance: 5, itemDespawn: false,
            itemDespawnCheck: 60, itemDespawnRate: 600,
        };
        this.guilds = {
            guildPrice: 50000, recruitCost: 1000, minDeposit: 1000,
            maxNameLength: 24, maxDescLength: 240, maxRankLength: 16,
            maxWidth: 190, bankEnabled: true, createMembers: 10,
            maxMembers: 5000, bankMax: 2000000000,
            showRecruiters: true, customRanks: false,
            editRank: 1, kickRank: 1, promoteRank: 1,
            promoteSameRank: 1, demoteRank: 1, recruitRank: 2,
            disbandRank: 0, multipleFounders: true,
            announce: true, dateFormat: '%Y/%m/%d',
            rankNames: ['Leader', 'Recruiter', 'Member', '', '', '', '', '', 'Initiate', 'New Member'],
        };
        this.boards = {
            adminBoard: 8, adminBoardLimit: 100,
            maxPosts: 20, maxUserPosts: 6,
            maxRecentPosts: 2, recentPostTime: 1800,
            maxSubjectLength: 32, maxPostLength: 2048,
            datePosts: true,
        };
        this.misc = {
            startItems: [], startSpells: [],
            startEquipMale: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            startEquipFemale: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            startMap: 0, startX: 0, startY: 0,
            jailMap: 76, jailX: 6, jailY: 7, unjailX: 8, unjailY: 11,
            welcomePacket: true, baseMinDamage: 0, baseMaxDamage: 1,
            baseDamageAtZero: true, silentMute: true,
            citizenSubscribeAnytime: false, citizenUnsubscribeAnywhere: false,
            innSleepCostBase: 0, innSleepCostPerHP: 1, innSleepCostPerTP: 1,
            tradeAddQuantity: false, logReports: false, reportChatLogSize: 25,
            useDutyAdmin: false, noInteractDefault: 0, noInteractDefaultAdmin: 2,
            clockMaxDelta: 1000,
            shareMode: 2, partyShareMode: 2, dropRateMode: 3,
            rangedDistance: 5, chatLength: 128,
            ghostNPC: false, ghostArena: false, allowStats: true,
            limitDamage: true, deathRecover: 0.50, deadly: false,
            jukeboxTimer: 90, warpSuck: 15, oldReports: false,
            evacuateSound: 51, evacuateLength: 30, evacuateStep: 10, evacuateTick: 2,
            useClassFormulas: false, useAdjustedStats: true,
            weddingRing: 374, weddingMinLevel: 5,
            weddingOutfitMale: [133], weddingOutfitFemale: [163], weddingMusic: 40,
            defaultBanLength: 7200,
            itemDespawn: false, itemDespawnCheck: 60, itemDespawnRate: 600,
        };
        this.extra = {
            ghostTimer: 4, spellCastCooldown: 600, maxSkills: 48,
            maxCharacters: 3, seeDistance: 11, dropDistance: 2,
            maxHairStyle: 20, maxHairColor: 9, maxSkin: 6,
            createMinHairStyle: 1, createMaxHairStyle: 20,
            createMinHairColor: 0, createMaxHairColor: 9,
            createMinSkin: 0, createMaxSkin: 3,
            barberBase: 0, barberStep: 200,
            bankUpgradeBase: 1000, bankUpgradeStep: 1000,
            jukeboxSongs: 20, jukeboxPrice: 25,
            marriagePrice: 500, divorcePrice: 10000, doorTimer: 3,
            chatMaxWidth: 1400, accountMinLength: 4, accountMaxLength: 16,
            passwordMinLength: 6, passwordMaxLength: 64,
            limitAttack: 251, muteLength: 90,
            instrumentItems: [49, 50],
            chestSlots: 5, chestSpawnRandomization: 0,
            maxBank: 200, baseBankSize: 25,
            bankSizeStep: 5, maxBankUpgrades: 7,
            packetRateFace: 120, packetRateWalk: 400, packetRateAttack: 500,
        };
        this.arenas = { arenas: {} };
        this.lang = {};
    }

    /**
     * Load all configs from the config directory.
     */
    loadAll(): void {
        this.loadShops();
        this.loadDrops();
        this.loadSkills();
        this.loadHome();
        this.loadSpeech();
        this.loadFormulas();
        this.loadAdmin();
        this.loadRates();
        this.loadLimits();
        this.loadNpc();
        this.loadPk();
        this.loadGuilds();
        this.loadBoards();
        this.loadMisc();
        this.loadExtra();
        this.loadArenas();
        this.loadLang();
    }

    private readJson(fileName: string): any {
        const filePath = path.join(this.configDir, fileName);
        if (!fs.existsSync(filePath)) {
            Logger.dim('CONFIG', `${fileName} not found, using defaults`);
            return null;
        }
        return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    }

    private loadShops(): void {
        const data = this.readJson('shops.json');
        if (!data?.shops) return;
        for (const [vendorId, shop] of Object.entries(data.shops)) {
            this.shops.set(Number(vendorId), shop as ShopEntry);
        }
    }

    private loadDrops(): void {
        const data = this.readJson('drops.json');
        if (!data?.drops) return;
        for (const [npcId, drops] of Object.entries(data.drops)) {
            this.drops.set(Number(npcId), drops as DropEntry[]);
        }
    }

    private loadSkills(): void {
        const data = this.readJson('skills.json');
        if (!data?.skills) return;
        for (const [vendorId, master] of Object.entries(data.skills)) {
            this.skills.set(Number(vendorId), master as SkillMasterEntry);
        }
    }

    private loadHome(): void {
        const data = this.readJson('home.json');
        if (!data) return;

        if (data.spawnPoints) {
            for (const [key, sp] of Object.entries(data.spawnPoints)) {
                this.spawnPoints.set(key, sp as SpawnPoint);
            }
        }

        if (data.levelTiers) {
            for (const [level, pointKey] of Object.entries(data.levelTiers)) {
                this.levelTiers.set(Number(level), pointKey as string);
            }
        }
    }

    private loadSpeech(): void {
        const data = this.readJson('speech.json');
        if (!data?.speech) return;
        for (const [npcId, entry] of Object.entries(data.speech)) {
            this.speech.set(Number(npcId), entry as SpeechEntry);
        }
    }

    private loadFormulas(): void {
        const data = this.readJson('formulas.json');
        if (!data) return;
        this.formulas = data as FormulasConfig;
    }

    private loadAdmin(): void {
        const data = this.readJson('admin.json');
        if (!data) return;
        this.admin = data as AdminConfig;
    }

    private loadRates(): void {
        const data = this.readJson('rates.json');
        if (!data) return;
        Object.assign(this.rates, data);
    }

    private loadLimits(): void {
        const data = this.readJson('limits.json');
        if (!data) return;
        Object.assign(this.limits, data);
    }

    private loadNpc(): void {
        const data = this.readJson('npc.json');
        if (!data) return;
        Object.assign(this.npcConfig, data);
    }

    private loadPk(): void {
        const data = this.readJson('pk.json');
        if (!data) return;
        Object.assign(this.pk, data);
    }

    private loadGuilds(): void {
        const data = this.readJson('guilds.json');
        if (!data) return;
        Object.assign(this.guilds, data);
    }

    private loadBoards(): void {
        const data = this.readJson('boards.json');
        if (!data) return;
        Object.assign(this.boards, data);
    }

    private loadMisc(): void {
        const data = this.readJson('misc.json');
        if (!data) return;
        Object.assign(this.misc, data);
    }

    private loadExtra(): void {
        const data = this.readJson('extra.json');
        if (!data) return;
        Object.assign(this.extra, data);
    }

    private loadArenas(): void {
        const data = this.readJson('arenas.json');
        if (!data) return;
        Object.assign(this.arenas, data);
    }

    private loadLang(): void {
        const data = this.readJson('lang.json');
        if (!data) return;
        this.lang = data as LangStrings;
    }

    /**
     * Get a localized string, with optional {N} replacements.
     */
    i18n(key: string, ...args: any[]): string {
        let str = this.lang[key] || key;
        for (let i = 0; i < args.length; i++) {
            str = str.replace(`{${i + 1}}`, String(args[i]));
        }
        return str;
    }

    /**
     * Check if a command is allowed for the given admin level.
     */
    canUseCommand(command: string, adminLevel: number): boolean {
        const required = this.admin.commands[command];
        if (required === undefined) return adminLevel >= 4; // unknown commands require HGM
        return adminLevel >= required;
    }

    /**
     * Get the spawn point for a given level.
     */
    getSpawnPoint(level: number): SpawnPoint | undefined {
        // Find the highest tier <= level
        let bestTier = -1;
        for (const [tierLevel] of this.levelTiers) {
            if (tierLevel <= level && tierLevel > bestTier) {
                bestTier = tierLevel;
            }
        }

        if (bestTier === -1) bestTier = 0;

        const pointKey = this.levelTiers.get(bestTier);
        if (!pointKey) return undefined;
        return this.spawnPoints.get(pointKey);
    }
}
