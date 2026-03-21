/**
 * Packet handler registry — singleton that stores all registered handlers.
 * Handlers self-register by importing their module at server startup.
 */
export class PacketHandler {
    static _instance = null;
    handlers = new Map();
    static get instance() {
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
    register(family, action, fn, allowState, delay = 0) {
        const key = `${family}_${action}`;
        this.handlers.set(key, { fn, allowState, delay });
    }
    /**
     * Get a registered handler for the given family + action.
     */
    get(family, action) {
        return this.handlers.get(`${family}_${action}`);
    }
    /**
     * Check if a handler exists for the given family + action.
     */
    has(family, action) {
        return this.handlers.has(`${family}_${action}`);
    }
}
