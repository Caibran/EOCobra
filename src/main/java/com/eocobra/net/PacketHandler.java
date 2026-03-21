package com.eocobra.net;

import dev.cirras.data.EoReader;
import dev.cirras.protocol.net.PacketAction;
import dev.cirras.protocol.net.PacketFamily;
import java.util.HashMap;
import java.util.Map;

/**
 * Packet handler registry — singleton that stores all registered handlers.
 */
public final class PacketHandler {
    private static final PacketHandler INSTANCE = new PacketHandler();

    @FunctionalInterface
    public interface HandlerFn {
        void handle(EOClient client, EoReader reader);
    }

    public record Entry(HandlerFn fn, String allowState, double delay) {
    }

    private final Map<String, Entry> handlers = new HashMap<>();

    private PacketHandler() {
    }

    public static PacketHandler instance() {
        return INSTANCE;
    }

    public void register(PacketFamily family, PacketAction action, HandlerFn fn, String allowState, double delay) {
        handlers.put(family.asInteger() + "_" + action.asInteger(), new Entry(fn, allowState, delay));
    }

    public void register(int family, int action, HandlerFn fn, String allowState, double delay) {
        handlers.put(family + "_" + action, new Entry(fn, allowState, delay));
    }

    public Entry get(int family, int action) {
        return handlers.get(family + "_" + action);
    }

    public boolean has(int family, int action) {
        return handlers.containsKey(family + "_" + action);
    }
}
