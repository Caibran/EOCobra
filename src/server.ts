import * as fs from 'node:fs';
import * as path from 'node:path';
import * as readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { EOServer } from './net/EOServer.js';
import { Logger } from './utils/Logger.js';
import { PacketFamily, PacketAction, EoWriter } from 'eolib';
import { ClientState } from './net/EOClient.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const configPath = path.join(__dirname, '..', 'config', 'config.json');

// ─── Boot ───────────────────────────────────────────────────────────────────────

Logger.banner();

const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));

const server = new EOServer(config);
server.start();

// ─── Stdin Reader (Dashboard Console Input) ─────────────────────────────────────

const rl = readline.createInterface({ input: process.stdin, terminal: false });

rl.on('line', (line: string) => {
    const text = line.trim();
    if (!text) return;

    if (text.startsWith('$')) {
        // Admin command from dashboard — try to handle it
        const cmd = text.substring(1).trim();
        Logger.log('DASHBOARD', `Admin command: $${cmd}`);

        // Handle common server commands directly
        const parts = cmd.split(' ');
        const name = parts[0].toLowerCase();

        if (name === 'shutdown' || name === 'exit') {
            server.shutdown();
        } else if (name === 'announce' || name === 'ann') {
            const msg = parts.slice(1).join(' ');
            if (msg) broadcastAnnounce('Server', msg, server);
        } else if (name === 'kick') {
            const target = parts[1]?.toLowerCase();
            if (target) {
                for (const [, c] of server.clients) {
                    if (c.character?.name === target) {
                        Logger.log('DASHBOARD', `Kicking ${target}`);
                        c.close();
                        break;
                    }
                }
            }
        } else if (name === 'online' || name === 'who') {
            const names: string[] = [];
            for (const [, c] of server.clients) {
                if (c.state === ClientState.Playing && c.character) {
                    names.push(c.character.name);
                }
            }
            Logger.log('DASHBOARD', `Online (${names.length}): ${names.join(', ') || 'none'}`);
        } else {
            Logger.log('DASHBOARD', `Unknown command: $${cmd}`);
        }
    } else {
        // Plain text — broadcast as server message to all players
        Logger.log('DASHBOARD', `Broadcasting: ${text}`);
        broadcastServerMessage(text, server);
    }
});

/**
 * Broadcast a server message to all playing clients.
 * Shows as a Talk_Server packet (white system text).
 */
function broadcastServerMessage(message: string, srv: EOServer): void {
    for (const [, client] of srv.clients) {
        if (client.state !== ClientState.Playing) continue;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Server);
        writer.addByte(PacketFamily.Talk);
        writer.addString(message);
        client.send(writer);
    }
}

/**
 * Broadcast an announcement to all playing clients.
 * Shows as a Talk_Announce packet (announcement bar text).
 */
function broadcastAnnounce(from: string, message: string, srv: EOServer): void {
    for (const [, client] of srv.clients) {
        if (client.state !== ClientState.Playing) continue;

        const writer = new EoWriter();
        writer.addByte(PacketAction.Announce);
        writer.addByte(PacketFamily.Talk);
        writer.addString(from);
        writer.addByte(255);
        writer.addString(message);
        client.send(writer);
    }
}

// Graceful shutdown — save all characters on Ctrl+C / kill
process.on('SIGINT', () => server.shutdown());
process.on('SIGTERM', () => server.shutdown());
