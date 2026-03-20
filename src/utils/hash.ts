import { createHash } from 'node:crypto';

/**
 * The stupid_hash challenge-response function.
 * Used during Init handshake for server verification.
 *
 * eolib provides `serverVerificationHash` for this, but we keep a local copy
 * as reference and fallback.
 */
export function stupidHash(i: number): number {
    ++i;
    return 110905 + (i % 9 + 1) * ((11092004 - i) % ((i % 11 + 1) * 119)) * 119 + i % 2004;
}

/**
 * Hash a password using SHA-256 with salt+username+password.
 */
export function hashPassword(salt: string, username: string, password: string): string {
    const input = salt + username + password;
    return createHash('sha256').update(input).digest('hex');
}

/**
 * Verify a password against a stored hash.
 */
export function checkPassword(salt: string, username: string, password: string, storedHash: string): boolean {
    return hashPassword(salt, username, password) === storedHash;
}

/**
 * Generate a random integer in range [min, max] inclusive.
 */
export function randInt(min: number, max: number): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}
