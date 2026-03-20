import { Logger } from '../utils/Logger.js';
import * as net from 'node:net';
import {
    EoReader,
    EoWriter,
    PacketFamily,
    PacketAction,
} from 'eolib';
import {
    interleave,
    deinterleave,
    flipMsb,
    swapMultiples,
} from 'eolib';
import type { EOServer } from './EOServer.js';

/**
 * Client connection states (mirrors etheos's state machine).
 */
export enum ClientState {
    Uninitialized = 0,
    Initialized = 1,
    LoggedIn = 2,
    Playing = 3,
}

/**
 * Action in the per-client action queue.
 */
interface QueuedAction {
    family: number;
    action: number;
    data: Uint8Array;
    readyAt: number;
}

// ─── Utilities ──────────────────────────────────────────────────────────────

function randInt(min: number, max: number): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Per-connection wrapper with EO packet framing, encryption, and state machine.
 * Sequence handling mirrors etheos/src/eoclient.cpp exactly.
 */
export class EOClient {
    public readonly id: number;
    public readonly remoteAddress: string;
    public state: ClientState = ClientState.Uninitialized;

    // Encryption
    public encodeMultiple = 0;
    public decodeMultiple = 0;

    // Session data
    public hdid = 0;
    public version = 0;
    public accepted = false;
    public needPong = false;

    // Player / Character references (set during login/welcome)
    public player: any = null;
    public character: any = null;

    // ─── Sequence (mirrors etheos exactly) ───────────────────────────────────
    // etheos: seq_start, upcoming_seq_start, seq
    private seqStart = 0;
    private upcomingSeqStart = -1;
    private seq = 0;

    // Account creation session
    public createId = 0;
    public charOpId = 0;

    // Action queue
    private actionQueue: QueuedAction[] = [];
    private lastHandlerTime: Map<string, number> = new Map();

    // Packet framing state
    private recvBuffer = Buffer.alloc(0);
    private socket: net.Socket;
    private server_: EOServer;

    constructor(id: number, socket: net.Socket, server: EOServer) {
        this.id = id;
        this.socket = socket;
        this.server_ = server;
        this.remoteAddress = socket.remoteAddress || 'unknown';

        socket.on('data', (chunk: Buffer) => this.onData(chunk));
    }

    /**
     * Get the server reference.
     */
    get server(): EOServer {
        return this.server_;
    }

    // ─── Sequence System (etheos mirror) ────────────────────────────────────

    /**
     * Initialize sequence for Init handshake.
     * etheos: client->InitNewSequence() → seq_start = rand(0, 1757)
     */
    initNewSequence(): void {
        this.seqStart = randInt(0, 1757);
    }

    /**
     * Get the 2 raw bytes (s1, s2) to send in the Init reply.
     * etheos: client->GetSeqInitBytes()
     *   s1_max = (seq_start + 13) / 7
     *   s1_min = max(0, (seq_start - 252 + 13 + 6) / 7)
     *   s1 = rand(s1_min, s1_max)
     *   s2 = seq_start - s1 * 7 + 13
     */
    getSeqInitBytes(): [number, number] {
        const s1Max = Math.trunc((this.seqStart + 13) / 7);
        const s1Min = Math.max(0, Math.trunc((this.seqStart - 252 + 13 + 6) / 7));
        const s1 = randInt(s1Min, s1Max);
        const s2 = this.seqStart - s1 * 7 + 13;
        return [s1, s2];
    }

    /**
     * Generate the next expected sequence value.
     * etheos: client->GenSequence()
     *   result = uint32(seq_start + seq)
     *   seq = (seq + 1) % 10
     */
    genSequence(): number {
        const result = (this.seqStart + this.seq) >>> 0; // unsigned 32-bit
        this.seq = (this.seq + 1) % 10;
        return result;
    }

    /**
     * Get current seq_start (needed for Account_Request reply).
     * etheos: client->GetSeqStart()
     */
    getSeqStart(): number {
        return this.seqStart;
    }

    /**
     * Prepare a new sequence for Ping (keepalive update).
     * etheos: client->PingNewSequence()
     *   upcoming_seq_start = rand(0, 1757)
     */
    pingNewSequence(): void {
        this.upcomingSeqStart = randInt(0, 1757);
    }

    /**
     * Get the ping update bytes (seq1=short, seq2=char).
     * etheos: client->GetSeqUpdateBytes()
     *   s1 = rand(upcoming_seq_start, upcoming_seq_start + 252)
     *   s2 = s1 - upcoming_seq_start
     */
    getSeqUpdateBytes(): [number, number] {
        const s1 = randInt(this.upcomingSeqStart, this.upcomingSeqStart + 252);
        const s2 = s1 - this.upcomingSeqStart;
        return [s1, s2];
    }

    /**
     * Apply the upcoming sequence (on pong response).
     * etheos: client->PongNewSequence()
     *   seq_start = upcoming_seq_start
     */
    pongNewSequence(): void {
        this.seqStart = this.upcomingSeqStart;
    }

    /**
     * Reset sequence for account reply.
     * etheos: client->AccountReplyNewSequence()
     *   seq_start = rand(0, 240)
     */
    accountReplyNewSequence(): void {
        this.seqStart = randInt(0, 240);
    }

    // ─── Packet Framing ─────────────────────────────────────────────────────────

    /**
     * Handle incoming raw TCP data — assemble packets from the stream.
     */
    private onData(chunk: Buffer): void {
        this.recvBuffer = Buffer.concat([this.recvBuffer, chunk]);

        while (this.recvBuffer.length >= 2) {
            // Read 2-byte EO-encoded length
            const rawLen = new Uint8Array([this.recvBuffer[0], this.recvBuffer[1]]);
            const reader = new EoReader(rawLen);
            const dataLength = reader.getShort();

            if (this.recvBuffer.length < 2 + dataLength) {
                break; // Not enough data yet
            }

            // Extract the packet data (after the 2-byte length)
            const packetData = new Uint8Array(this.recvBuffer.subarray(2, 2 + dataLength));
            this.recvBuffer = this.recvBuffer.subarray(2 + dataLength);

            this.processPacket(packetData);
        }
    }

    /**
     * Process a single raw packet — mirrors etheos EOClient::Execute() exactly.
     *
     * etheos flow:
     *   1. Decode (deinterleave, flipMsb, swapMultiples on data WITHOUT length prefix)
     *   2. If NOT Init:
     *      a. Check if ping reply → PongNewSequence() BEFORE reading sequence
     *      b. GenSequence() on server side
     *      c. Read client sequence (char or short depending on value)
     *      d. Compare (but don't disconnect unless EnforceSequence)
     *   3. If Init:
     *      a. GenSequence() anyway (burns one counter tick)
     *   4. Queue handler
     */
    private processPacket(rawData: Uint8Array): void {
        let data = rawData;

        // Read action/family BEFORE decryption to check for Init
        const rawAction = data[0];
        const rawFamily = data[1];
        const isInitPacket = rawFamily === PacketFamily.Init && rawAction === PacketAction.Init;

        // Decrypt if encryption is active (non-Init packets)
        if (!isInitPacket && this.decodeMultiple > 0) {
            deinterleave(data);
            flipMsb(data);
            swapMultiples(data, this.decodeMultiple);
        }

        // Create reader from decoded data (skip action + family bytes)
        const packetReader = new EoReader(data);
        const packetAction = packetReader.getByte();
        const packetFamily = packetReader.getByte();

        // ─── Sequence handling (mirrors etheos Execute exactly) ────────
        if (packetFamily !== PacketFamily.Init) {
            // Check for ping reply — etheos does PongNewSequence BEFORE reading sequence
            const isPingReply = (packetFamily === PacketFamily.Connection && packetAction === PacketAction.Ping);
            if (isPingReply) {
                this.pongNewSequence();
            }

            // Generate server-side expected sequence
            const serverSeq = this.genSequence();

            // Read client sequence
            let clientSeq: number;
            if (serverSeq >= 253) {
                clientSeq = packetReader.getShort();
            } else {
                clientSeq = packetReader.getChar();
            }

            if (clientSeq !== serverSeq) {
                Logger.dim('NET', `Client #${this.id} Sequence mismatch: expected ${serverSeq}, got ${clientSeq}`);
            }
        } else {
            // etheos burns a GenSequence() even for Init packets
            this.genSequence();
        }

        // Slice reader to remaining data
        const payloadReader = packetReader.slice();

        // Dispatch to handler
        const handlerKey = `${packetFamily}_${packetAction}`;
        const handler = this.server_.handler.get(packetFamily, packetAction);

        if (handler) {
            if (handler.delay > 0) {
                // Queue with rate limiting
                const readyAt = (this.lastHandlerTime.get(handlerKey) || 0) + handler.delay * 1000;
                this.actionQueue.push({
                    family: packetFamily,
                    action: packetAction,
                    data: data.slice(packetReader.position),
                    readyAt: Math.max(readyAt, Date.now()),
                });
            } else {
                // Execute immediately
                this.executeHandler(packetFamily, packetAction, payloadReader);
            }
        } else {
            Logger.dim('NET', `Client #${this.id} Unhandled packet: Family=${packetFamily} Action=${packetAction}`);
        }
    }

    /**
     * Execute a handler for the given packet.
     */
    private executeHandler(family: number, action: number, reader: EoReader): void {
        const handler = this.server_.handler.get(family, action);
        if (!handler) return;

        // State check
        if (!this.checkState(handler.allowState)) {
            Logger.dim('NET', `Client #${this.id} State check failed for ${family}:${action} (state=${this.state}, required=${handler.allowState})`);
            return;
        }

        try {
            handler.fn(this, reader);
        } catch (err) {
            Logger.error('NET', `Client #${this.id} Handler error for ${family}:${action}: ${err}`);
        }

        this.lastHandlerTime.set(`${family}_${action}`, Date.now());
    }

    /**
     * Check if client state matches the handler's required state.
     */
    private checkState(allowState: string): boolean {
        switch (allowState) {
            case 'any': return true;
            case 'uninitialized': return this.state === ClientState.Uninitialized;
            case 'menu': return this.state >= ClientState.Initialized;
            case 'character_menu': return this.state === ClientState.LoggedIn;
            case 'logging_in': return this.state === ClientState.LoggedIn;
            case 'playing': return this.state === ClientState.Playing;
            default: return false;
        }
    }

    // ─── Action Queue ──────────────────────────────────────────────────────────

    /**
     * Pump the action queue — execute any actions that are ready.
     */
    pumpActionQueue(): void {
        const now = Date.now();
        const ready: QueuedAction[] = [];
        const remaining: QueuedAction[] = [];

        for (const action of this.actionQueue) {
            if (action.readyAt <= now) {
                ready.push(action);
            } else {
                remaining.push(action);
            }
        }

        this.actionQueue = remaining;

        for (const action of ready) {
            const reader = new EoReader(new Uint8Array(action.data));
            this.executeHandler(action.family, action.action, reader);
        }
    }

    // ─── Sending ────────────────────────────────────────────────────────────────

    /**
     * Send a raw packet (from an EoWriter) to the client.
     * Handles encryption and framing.
     */
    send(writer: EoWriter): void {
        if (this.socket.destroyed) return;

        let data = writer.toByteArray();
        const action = data[0];
        const family = data[1];

        const isInitPacket = family === PacketFamily.Init && action === PacketAction.Init;

        // Encrypt if encryption is active
        if (!isInitPacket && this.encodeMultiple > 0) {
            swapMultiples(data, this.encodeMultiple);
            flipMsb(data);
            interleave(data);
        }

        // Frame: 2-byte EO-encoded length prefix
        const lengthWriter = new EoWriter();
        lengthWriter.addShort(data.length);
        const lengthBytes = lengthWriter.toByteArray();

        const frame = Buffer.concat([
            Buffer.from(lengthBytes),
            Buffer.from(data),
        ]);

        this.socket.write(frame);
    }

    /**
     * Build and send a packet with the given family and action.
     */
    sendRaw(family: PacketFamily, action: PacketAction, buildFn: (writer: EoWriter) => void): void {
        const writer = new EoWriter();
        writer.addByte(action);
        writer.addByte(family);
        buildFn(writer);
        this.send(writer);
    }

    // ─── Ping ──────────────────────────────────────────────────────────────────

    /**
     * Send a keepalive ping to the client.
     * etheos: Connection_Player with seq update bytes.
     */
    ping(): void {
        if (this.needPong) {
            Logger.dim('NET', `Client #${this.id} Ping timeout`);
            this.close();
            return;
        }

        this.pingNewSequence();
        const [s1, s2] = this.getSeqUpdateBytes();

        const writer = new EoWriter();
        writer.addByte(PacketAction.Player);
        writer.addByte(PacketFamily.Connection);
        writer.addShort(s1);
        writer.addChar(s2);
        this.send(writer);

        this.needPong = true;
    }

    // ─── Close ──────────────────────────────────────────────────────────────────

    /**
     * Close the connection.
     */
    close(): void {
        if (!this.socket.destroyed) {
            this.socket.destroy();
        }
    }
}
