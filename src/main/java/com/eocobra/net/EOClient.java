package com.eocobra.net;

import com.eocobra.utils.Logger;
import dev.cirras.data.EoReader;
import dev.cirras.data.EoWriter;
import dev.cirras.encrypt.EncryptionUtils;
import dev.cirras.packet.*;
import dev.cirras.protocol.net.Packet;
import dev.cirras.protocol.net.PacketAction;
import dev.cirras.protocol.net.PacketFamily;
import dev.cirras.protocol.net.server.ConnectionPlayerServerPacket;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.SocketChannel;
import java.util.*;
import java.util.Random;

/**
 * Per-connection wrapper with EO packet framing, encryption, and state machine.
 * Sequence handling mirrors etheos/src/eoclient.cpp exactly.
 */
public class EOClient {
    public final int id;
    public final String remoteAddress;
    public volatile ClientState state = ClientState.UNINITIALIZED;

    // Encryption
    public int encodeMultiple = 0;
    public int decodeMultiple = 0;

    // Session data
    public int hdid = 0;
    public int version = 0;
    public boolean accepted = false;
    public boolean needPong = false;

    // Player / Character references
    public Object player = null;
    public Map<String, Object> character = null;

    // Sequence management via eolib's PacketSequencer
    private final PacketSequencer sequencer = new PacketSequencer(SequenceStart.zero());
    private PingSequenceStart upcomingPingSeq = null;
    private final Random seqRandom = new Random();

    // Account creation session
    public int createId = 0;
    public int charOpId = 0;

    // Action queue
    private record QueuedAction(int family, int action, byte[] data, long readyAt) {
    }

    private final List<QueuedAction> actionQueue = new ArrayList<>();
    private final Map<String, Long> lastHandlerTime = new HashMap<>();

    // Packet framing
    private ByteBuffer recvBuffer = ByteBuffer.allocate(65536);
    private final SocketChannel socket;
    private final EOServer server_;

    // Trade / Party / Guild session data
    public Integer pendingTradeTarget;
    public Object tradeSession;
    public Object partyData;
    public Integer partyTrustSend;
    public Integer partyTrustRecv;
    public Integer partySendType;
    public String guildCreateTag;
    public String guildCreateName;
    public String guildJoinTag;

    public EOClient(int id, SocketChannel socket, EOServer server) {
        this.id = id;
        this.socket = socket;
        this.server_ = server;
        String addr;
        try {
            addr = socket.getRemoteAddress().toString();
        } catch (IOException e) {
            addr = "unknown";
        }
        this.remoteAddress = addr;
        this.recvBuffer.flip(); // start in read mode with 0 bytes
    }

    public EOServer getServer() {
        return server_;
    }

    // ─── Sequence System (uses eolib's PacketSequencer) ─────────────────────
    public InitSequenceStart initNewSequence() {
        var start = InitSequenceStart.generate(seqRandom);
        sequencer.setSequenceStart(start);
        return start;
    }

    public int genSequence() {
        return sequencer.nextSequence();
    }

    public PingSequenceStart pingNewSequence() {
        var start = PingSequenceStart.generate(seqRandom);
        upcomingPingSeq = start;
        return start;
    }

    public void pongNewSequence() {
        if (upcomingPingSeq != null) {
            sequencer.setSequenceStart(upcomingPingSeq);
            upcomingPingSeq = null;
        }
    }

    public AccountReplySequenceStart accountReplyNewSequence() {
        var start = AccountReplySequenceStart.generate(seqRandom);
        sequencer.setSequenceStart(start);
        return start;
    }

    // ─── Packet Framing ─────────────────────────────────────────────────────
    /**
     * Called when data is available on the socket. Reads and processes packets.
     */
    public void onDataAvailable() {
        try {
            ByteBuffer temp = ByteBuffer.allocate(8192);
            int bytesRead = socket.read(temp);
            if (bytesRead == -1) {
                close();
                return;
            }
            if (bytesRead == 0)
                return;

            temp.flip();

            // Compact existing data and append new
            ByteBuffer newBuf = ByteBuffer.allocate(recvBuffer.remaining() + bytesRead);
            newBuf.put(recvBuffer);
            newBuf.put(temp);
            newBuf.flip();
            recvBuffer = newBuf;

            // Process complete packets
            while (recvBuffer.remaining() >= 2) {
                recvBuffer.mark();
                byte[] lenBytes = new byte[2];
                recvBuffer.get(lenBytes);
                EoReader lr = new EoReader(lenBytes);
                int dataLength = lr.getShort();

                if (recvBuffer.remaining() < dataLength) {
                    recvBuffer.reset();
                    break;
                }

                byte[] packetData = new byte[dataLength];
                recvBuffer.get(packetData);
                processPacket(packetData);
            }

            // Compact
            if (recvBuffer.remaining() > 0) {
                ByteBuffer compacted = ByteBuffer.allocate(recvBuffer.remaining());
                compacted.put(recvBuffer);
                compacted.flip();
                recvBuffer = compacted;
            } else {
                recvBuffer = ByteBuffer.allocate(0);
                recvBuffer.flip();
            }
        } catch (IOException e) {
            Logger.dim("NET", "Client #" + id + " read error: " + e.getMessage());
            close();
        }
    }

    private void processPacket(byte[] rawData) {
        int rawAction = rawData[0] & 0xFF;
        int rawFamily = rawData[1] & 0xFF;
        boolean isInitPacket = rawFamily == PacketFamily.INIT.asInteger() && rawAction == PacketAction.INIT.asInteger();

        // Decrypt if encryption is active
        if (!isInitPacket && decodeMultiple > 0) {
            EncryptionUtils.deinterleave(rawData);
            EncryptionUtils.flipMsb(rawData);
            EncryptionUtils.swapMultiples(rawData, decodeMultiple);
        }

        EoReader packetReader = new EoReader(rawData);
        int packetAction = packetReader.getByte();
        int packetFamily = packetReader.getByte();

        // Sequence handling
        if (packetFamily != PacketFamily.INIT.asInteger()) {
            boolean isPingReply = (packetFamily == PacketFamily.CONNECTION.asInteger()
                    && packetAction == PacketAction.PING.asInteger());
            if (isPingReply) {
                pongNewSequence();
            }
            int serverSeq = genSequence();
            int clientSeq;
            if (serverSeq >= 253) {
                clientSeq = packetReader.getShort();
            } else {
                clientSeq = packetReader.getChar();
            }
            if (clientSeq != serverSeq) {
                Logger.dim("NET", "Client #" + id + " Sequence mismatch: expected " + serverSeq + ", got " + clientSeq);
            }
        } else {
            genSequence();
        }

        EoReader payloadReader = packetReader.slice();

        // Dispatch to handler
        String handlerKey = packetFamily + "_" + packetAction;
        PacketHandler.Entry handler = server_.getHandler().get(packetFamily, packetAction);
        if (handler != null) {
            if (handler.delay() > 0) {
                long readyAt = lastHandlerTime.getOrDefault(handlerKey, 0L) + (long) (handler.delay() * 1000);
                actionQueue.add(new QueuedAction(packetFamily, packetAction,
                        Arrays.copyOfRange(rawData, packetReader.getPosition(), rawData.length),
                        Math.max(readyAt, System.currentTimeMillis())));
            } else {
                executeHandler(packetFamily, packetAction, payloadReader);
            }
        } else {
            Logger.dim("NET",
                    "Client #" + id + " Unhandled packet: Family=" + packetFamily + " Action=" + packetAction);
        }
    }

    public void executeHandler(int family, int action, EoReader reader) {
        PacketHandler.Entry handler = server_.getHandler().get(family, action);
        if (handler == null)
            return;
        if (!checkState(handler.allowState())) {
            Logger.dim("NET", "Client #" + id + " State check failed for " + family + ":" + action);
            return;
        }
        try {
            handler.fn().handle(this, reader);
        } catch (Exception err) {
            Logger.error("NET",
                    "Client #" + id + " Handler error for " + family + ":" + action + ": " + err.getMessage());
            err.printStackTrace();
        }
        lastHandlerTime.put(family + "_" + action, System.currentTimeMillis());
    }

    private boolean checkState(String allowState) {
        return switch (allowState) {
            case "any" -> true;
            case "uninitialized" -> state == ClientState.UNINITIALIZED;
            case "menu" -> state.ordinal() >= ClientState.INITIALIZED.ordinal();
            case "character_menu", "logging_in" -> state == ClientState.LOGGED_IN;
            case "playing" -> state == ClientState.PLAYING;
            default -> false;
        };
    }

    // ─── Action Queue ──────────────────────────────────────────────────────
    public void pumpActionQueue() {
        long now = System.currentTimeMillis();
        List<QueuedAction> ready = new ArrayList<>();
        List<QueuedAction> remaining = new ArrayList<>();
        for (QueuedAction a : actionQueue) {
            if (a.readyAt <= now)
                ready.add(a);
            else
                remaining.add(a);
        }
        actionQueue.clear();
        actionQueue.addAll(remaining);
        for (QueuedAction a : ready) {
            EoReader reader = new EoReader(a.data);
            executeHandler(a.family, a.action, reader);
        }
    }

    // ─── Sending ────────────────────────────────────────────────────────────
    public synchronized void send(EoWriter writer) {
        try {
            if (!socket.isOpen())
                return;
            byte[] data = writer.toByteArray();
            int action = data[0] & 0xFF;
            int family = data[1] & 0xFF;
            boolean isInitPacket = family == PacketFamily.INIT.asInteger() && action == PacketAction.INIT.asInteger();

            if (!isInitPacket && encodeMultiple > 0) {
                EncryptionUtils.swapMultiples(data, encodeMultiple);
                EncryptionUtils.flipMsb(data);
                EncryptionUtils.interleave(data);
            }

            EoWriter lengthWriter = new EoWriter();
            lengthWriter.addShort(data.length);
            byte[] lengthBytes = lengthWriter.toByteArray();

            ByteBuffer frame = ByteBuffer.allocate(lengthBytes.length + data.length);
            frame.put(lengthBytes);
            frame.put(data);
            frame.flip();

            while (frame.hasRemaining()) {
                socket.write(frame);
            }
        } catch (IOException e) {
            Logger.dim("NET", "Client #" + id + " send error: " + e.getMessage());
            close();
        }
    }

    public void sendRaw(int family, int action, java.util.function.Consumer<EoWriter> buildFn) {
        EoWriter writer = new EoWriter();
        writer.addByte(action);
        writer.addByte(family);
        buildFn.accept(writer);
        send(writer);
    }

    /**
     * Send a structured eolib packet. Uses the Packet interface methods.
     */
    public void sendPacket(Packet packet) {
        EoWriter writer = new EoWriter();
        writer.addByte(packet.action().asInteger());
        writer.addByte(packet.family().asInteger());
        packet.serialize(writer);
        send(writer);
    }

    // ─── Ping ──────────────────────────────────────────────────────────────
    public void ping() {
        if (needPong) {
            Logger.dim("NET", "Client #" + id + " Ping timeout");
            close();
            return;
        }
        var seqStart = pingNewSequence();
        ConnectionPlayerServerPacket packet = new ConnectionPlayerServerPacket();
        packet.setSeq1(seqStart.getSeq1());
        packet.setSeq2(seqStart.getSeq2());
        sendPacket(packet);
        needPong = true;
    }

    // ─── Close ──────────────────────────────────────────────────────────────
    public void close() {
        try {
            if (socket.isOpen()) {
                socket.close();
            }
        } catch (IOException ignored) {
        }
    }

    public boolean isOpen() {
        return socket.isOpen();
    }

    public SocketChannel getSocket() {
        return socket;
    }
}
