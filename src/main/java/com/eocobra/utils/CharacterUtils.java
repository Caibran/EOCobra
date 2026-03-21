package com.eocobra.utils;

import java.util.Map;

/**
 * Shared utility methods for reading character/map data from Map<String,
 * Object> structures.
 * Replaces the duplicate n()/s()/l() methods that were copy-pasted into every
 * handler.
 */
public final class CharacterUtils {
    private CharacterUtils() {
    }

    /** Read an int value from a map, defaulting to 0. */
    public static int n(Map<String, Object> m, String k) {
        Object v = m.get(k);
        return v instanceof Number nn ? nn.intValue() : 0;
    }

    /** Read a long value from a map, defaulting to 0. */
    public static long l(Map<String, Object> m, String k) {
        Object v = m.get(k);
        return v instanceof Number nn ? nn.longValue() : 0;
    }

    /** Read a String value from a map, defaulting to "". */
    public static String s(Map<String, Object> m, String k) {
        Object v = m.get(k);
        return v != null ? v.toString() : "";
    }
}
