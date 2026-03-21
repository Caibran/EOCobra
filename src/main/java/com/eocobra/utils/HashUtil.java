package com.eocobra.utils;

import de.mkammerer.argon2.Argon2;
import de.mkammerer.argon2.Argon2Factory;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.concurrent.ThreadLocalRandom;

/**
 * Password hashing (Argon2id) and utility functions.
 */
public final class HashUtil {
    private static final Argon2 ARGON2 = Argon2Factory.create(Argon2Factory.Argon2Types.ARGON2id);

    // Argon2id parameters — tuned for game server (not too slow)
    private static final int ITERATIONS = 3;
    private static final int MEMORY_KB = 65536; // 64 MB
    private static final int PARALLELISM = 1;

    private HashUtil() {
    }

    /**
     * Hash a password using Argon2id.
     */
    public static String hashPassword(String password) {
        return ARGON2.hash(ITERATIONS, MEMORY_KB, PARALLELISM, password.toCharArray());
    }

    /**
     * Hash a password with salt+username+password using SHA-256 (matching JS
     * server).
     */
    public static String hashPassword(String salt, String username, String password) {
        return legacySha256(salt, username, password);
    }

    /**
     * Check password: tries Argon2id first, falls back to legacy SHA-256.
     */
    public static boolean checkPassword(String salt, String username, String password, String storedHash) {
        if (isLegacyHash(storedHash)) {
            return legacySha256(salt, username, password).equals(storedHash);
        }
        return verifyPassword(storedHash, password);
    }

    /**
     * Verify a password against an Argon2id hash.
     */
    public static boolean verifyPassword(String hash, String password) {
        return ARGON2.verify(hash, password.toCharArray());
    }

    /**
     * Legacy SHA-256 hash for migration from old JS passwords.
     * Format: sha256(salt + username + password)
     */
    public static String legacySha256(String salt, String username, String password) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest((salt + username + password).getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : digest) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new RuntimeException("SHA-256 not available", e);
        }
    }

    /**
     * Check if a hash looks like a legacy SHA-256 hex string (64 hex chars).
     */
    public static boolean isLegacyHash(String hash) {
        return hash != null && hash.length() == 64 && hash.matches("[0-9a-f]+");
    }

    /**
     * The stupid_hash challenge-response function.
     * Used during Init handshake for server verification.
     */
    public static int stupidHash(int i) {
        ++i;
        return 110905 + (i % 9 + 1) * ((11092004 - i) % ((i % 11 + 1) * 119)) * 119 + i % 2004;
    }

    /**
     * Random integer in range [min, max] inclusive.
     */
    public static int randInt(int min, int max) {
        if (min >= max)
            return min;
        return ThreadLocalRandom.current().nextInt(min, max + 1);
    }
}
