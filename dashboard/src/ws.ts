/**
 * WebSocket manager for connecting to the dashboard backend.
 * Handles reconnection, message routing, and status updates.
 */

export type LogCategory = 'info' | 'error' | 'warn' | 'chat' | 'command' | 'debug' | 'net';

export interface LogEntry {
    timestamp: number;
    category: LogCategory;
    text: string;
}

export interface ServerStatus {
    uptime: number;
    players: number;
    playerNames: string[];
    connections: number;
    memory: { heapUsed: number; heapTotal: number; rss: number };
}

type Listener<T> = (data: T) => void;

class EventBus {
    private listeners: Map<string, Set<Function>> = new Map();

    on<T>(event: string, fn: Listener<T>) {
        if (!this.listeners.has(event)) this.listeners.set(event, new Set());
        this.listeners.get(event)!.add(fn);
    }

    off(event: string, fn: Function) {
        this.listeners.get(event)?.delete(fn);
    }

    emit(event: string, data: any) {
        this.listeners.get(event)?.forEach(fn => fn(data));
    }
}

export const bus = new EventBus();

class WsManager {
    private ws: WebSocket | null = null;
    private reconnectTimer: number | null = null;
    private _connected = false;

    get connected() { return this._connected; }

    connect() {
        const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        const url = `${protocol}//${location.host}`;
        this.ws = new WebSocket(url);

        this.ws.onopen = () => {
            this._connected = true;
            bus.emit('ws:connected', true);
            if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
        };

        this.ws.onclose = () => {
            this._connected = false;
            bus.emit('ws:connected', false);
            this.scheduleReconnect();
        };

        this.ws.onerror = () => {
            this.ws?.close();
        };

        this.ws.onmessage = (ev) => {
            try {
                const msg = JSON.parse(ev.data);
                if (msg.type === 'log') {
                    bus.emit('log', msg.data as LogEntry);
                } else if (msg.type === 'history') {
                    bus.emit('log:history', msg.data as LogEntry[]);
                } else if (msg.type === 'status') {
                    bus.emit('status', msg.data as ServerStatus);
                }
            } catch { /* ignore parse errors */ }
        };
    }

    private scheduleReconnect() {
        if (this.reconnectTimer) return;
        this.reconnectTimer = window.setTimeout(() => {
            this.reconnectTimer = null;
            this.connect();
        }, 2000);
    }
}

export const ws = new WsManager();

// ── API helper ──────────────────────────────────────────────────────────────

export async function api<T = any>(path: string, options?: RequestInit): Promise<T> {
    const res = await fetch(path, {
        headers: { 'Content-Type': 'application/json' },
        ...options,
    });
    return res.json();
}
