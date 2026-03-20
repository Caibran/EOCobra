import { Logger } from '../utils/Logger.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
    EoReader,
    Eif,
    Enf,
    Esf,
    Ecf,
    Emf,
} from 'eolib';
import type { EifRecord, EnfRecord, EsfRecord, EcfRecord } from 'eolib';

/**
 * Game data file loader.
 * Loads EIF, ENF, ESF, ECF pub files and EMF map files using eolib's built-in readers.
 */
export class GameData {
    public eif: Eif | null = null;
    public enf: Enf | null = null;
    public esf: Esf | null = null;
    public ecf: Ecf | null = null;

    // Map cache
    public maps: Map<number, Emf> = new Map();

    // Raw file bytes for serving to clients
    public eifData: Uint8Array = new Uint8Array(0);
    public enfData: Uint8Array = new Uint8Array(0);
    public esfData: Uint8Array = new Uint8Array(0);
    public ecfData: Uint8Array = new Uint8Array(0);

    private pubDir: string;
    private mapsDir: string;

    constructor(pubDir: string, mapsDir: string) {
        this.pubDir = path.resolve(pubDir);
        this.mapsDir = path.resolve(mapsDir);
    }

    /**
     * Load all pub data files.
     */
    loadPubFiles(): void {
        this.loadEIF();
        this.loadENF();
        this.loadESF();
        this.loadECF();
    }

    private loadEIF(): void {
        const filePath = path.join(this.pubDir, 'dat001.eif');
        if (!fs.existsSync(filePath)) {
            Logger.warn('DATA', `EIF not found: ${filePath}`);
            return;
        }
        const data = new Uint8Array(fs.readFileSync(filePath));
        this.eifData = data;
        const reader = new EoReader(data);
        this.eif = Eif.deserialize(reader);
    }

    private loadENF(): void {
        const filePath = path.join(this.pubDir, 'dtn001.enf');
        if (!fs.existsSync(filePath)) {
            Logger.warn('DATA', `ENF not found: ${filePath}`);
            return;
        }
        const data = new Uint8Array(fs.readFileSync(filePath));
        this.enfData = data;
        const reader = new EoReader(data);
        this.enf = Enf.deserialize(reader);
    }

    private loadESF(): void {
        const filePath = path.join(this.pubDir, 'dsl001.esf');
        if (!fs.existsSync(filePath)) {
            Logger.warn('DATA', `ESF not found: ${filePath}`);
            return;
        }
        const data = new Uint8Array(fs.readFileSync(filePath));
        this.esfData = data;
        const reader = new EoReader(data);
        this.esf = Esf.deserialize(reader);
    }

    private loadECF(): void {
        const filePath = path.join(this.pubDir, 'dat001.ecf');
        if (!fs.existsSync(filePath)) {
            Logger.warn('DATA', `ECF not found: ${filePath}`);
            return;
        }
        const data = new Uint8Array(fs.readFileSync(filePath));
        this.ecfData = data;
        const reader = new EoReader(data);
        this.ecf = Ecf.deserialize(reader);
    }

    /**
     * Load a map file by ID.
     */
    loadMap(mapId: number): Emf | null {
        if (this.maps.has(mapId)) {
            return this.maps.get(mapId)!;
        }

        const fileName = String(mapId).padStart(5, '0') + '.emf';
        const filePath = path.join(this.mapsDir, fileName);

        if (!fs.existsSync(filePath)) {
            Logger.warn('DATA', `Map not found: ${filePath}`);
            return null;
        }

        const data = new Uint8Array(fs.readFileSync(filePath));
        const reader = new EoReader(data);
        const emf = Emf.deserialize(reader);
        this.maps.set(mapId, emf);
        return emf;
    }

    /**
     * Get raw map file bytes for sending to a client.
     */
    getMapBytes(mapId: number): Uint8Array | null {
        const fileName = String(mapId).padStart(5, '0') + '.emf';
        const filePath = path.join(this.mapsDir, fileName);
        if (!fs.existsSync(filePath)) return null;
        return new Uint8Array(fs.readFileSync(filePath));
    }

    /**
     * Get an item record by ID (1-indexed).
     */
    getItem(id: number): EifRecord | undefined {
        if (!this.eif || id < 1 || id > this.eif.items.length) return undefined;
        return this.eif.items[id - 1];
    }

    /**
     * Get an NPC record by ID (1-indexed).
     */
    getNpc(id: number): EnfRecord | undefined {
        if (!this.enf || id < 1 || id > this.enf.npcs.length) return undefined;
        return this.enf.npcs[id - 1];
    }

    /**
     * Get a spell record by ID (1-indexed).
     */
    getSpell(id: number): EsfRecord | undefined {
        if (!this.esf || id < 1 || id > this.esf.skills.length) return undefined;
        return this.esf.skills[id - 1];
    }

    /**
     * Get a class record by ID (1-indexed).
     */
    getClass(id: number): EcfRecord | undefined {
        if (!this.ecf || id < 1 || id > this.ecf.classes.length) return undefined;
        return this.ecf.classes[id - 1];
    }
}
