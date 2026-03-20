import { EoReader } from 'eolib';
import type { EOClient } from './EOClient.js';

/**
 * Handler function type — receives the client and a reader positioned after family+action+sequence.
 */
export type HandlerFn = (client: EOClient, reader: EoReader) => void;

/**
 * Registered handler entry.
 */
export interface HandlerEntry {
    fn: HandlerFn;
    allowState: string;
    delay: number;
}

/**
 * Packet handler registry — singleton that stores all registered handlers.
 * Handlers self-register by importing their module at server startup.
 */
export class PacketHandler {
    private static _instance: PacketHandler | null = null;
    private handlers: Map<string, HandlerEntry> = new Map();

    static get instance(): PacketHandler {
        if (!this._instance) {
            this._instance = new PacketHandler();
        }
        return this._instance;
    }

    /**
     * Register a handler for a packet family + action combination.
     *
     * @param family - PacketFamily enum value
     * @param action - PacketAction enum value
     * @param fn - handler function
     * @param allowState - required client state ('uninitialized', 'menu', 'character_menu', 'logging_in', 'playing', 'any')
     * @param delay - rate limit delay in seconds (0 = no delay)
     */
    register(family: number, action: number, fn: HandlerFn, allowState: string, delay = 0): void {
        const key = `${family}_${action}`;
        this.handlers.set(key, { fn, allowState, delay });
    }

    /**
     * Get a registered handler for the given family + action.
     */
    get(family: number, action: number): HandlerEntry | undefined {
        return this.handlers.get(`${family}_${action}`);
    }

    /**
     * Check if a handler exists for the given family + action.
     */
    has(family: number, action: number): boolean {
        return this.handlers.has(`${family}_${action}`);
    }
}
