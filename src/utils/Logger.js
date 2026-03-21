/**
 * Centralized server logger — clean boxed output with green accent.
 */
const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';
const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const YELLOW = '\x1b[33m';
const WHITE = '\x1b[37m';
const CYAN = '\x1b[36m';
const W = 55; // box inner width
export class Logger {
    // ── Startup Display ─────────────────────────────────
    static banner() {
        const art = [
            '  ______   ____   _____       _               ',
            ' |  ____| / __ \\ / ____|     | |              ',
            ' | |__   | |  | | |     ___  | |__  _ __ __ _ ',
            ' |  __|  | |  | | |    / _ \\ | \'_ \\| \'__/ _` |',
            ' | |____ | |__| | |___| (_) || |_) | | | (_| |',
            ' |______| \\____/ \\_____\\___(_)|_.__/|_|  \\__,_|',
        ];
        console.log('');
        for (const line of art) {
            console.log('  ' + GREEN + line + RESET);
        }
        console.log('');
        console.log('  ' + DIM + 'v0.1  \u00b7  Created by: Ghoul' + RESET);
        console.log('');
    }
    static startupSection(title, rows) {
        const titleLen = title.length + 2;
        const leftDash = Math.floor((W - titleLen) / 2);
        const rightDash = W - titleLen - leftDash;
        console.log('  ' + GREEN + '\u250c' + '\u2500'.repeat(leftDash) + ' ' + title + ' ' + '\u2500'.repeat(rightDash) + '\u2510' + RESET);
        for (const [label, value] of rows) {
            const dots = '.'.repeat(Math.max(2, 28 - label.length));
            const valStr = String(value);
            const content = '  ' + label + ' ' + dots + ' ' + valStr;
            const pad = W - content.length;
            console.log('  ' + GREEN + '\u2502' + RESET + WHITE + content + RESET + ' '.repeat(Math.max(0, pad)) + GREEN + '\u2502' + RESET);
        }
        console.log('  ' + GREEN + '\u2514' + '\u2500'.repeat(W) + '\u2518' + RESET);
        console.log('');
    }
    static ready(host, port, tick, ping) {
        console.log('  ' + GREEN + BOLD + '\u2714 Listening on ' + host + ':' + port + RESET);
        console.log('  ' + DIM + '\u2192 Tick: ' + tick + 'ms   |   Ping: ' + ping + 'ms' + RESET);
        console.log('');
    }
    static shutdownBanner(savedCount) {
        console.log('');
        console.log('  ' + GREEN + '\u250c' + '\u2500'.repeat(W) + '\u2510' + RESET);
        const msg = '  \u26a1 Shutdown complete \u2014 saved ' + savedCount + ' character(s)';
        const pad = W - msg.length;
        console.log('  ' + GREEN + '\u2502' + RESET + YELLOW + msg + RESET + ' '.repeat(Math.max(0, pad)) + GREEN + '\u2502' + RESET);
        console.log('  ' + GREEN + '\u2514' + '\u2500'.repeat(W) + '\u2518' + RESET);
        console.log('');
    }
    // ── Runtime Logging ─────────────────────────────────
    static log(tag, msg) {
        console.log('  ' + DIM + '[' + tag + ']' + RESET + ' ' + msg);
    }
    static dim(tag, msg) {
        console.log('  ' + DIM + '[' + tag + '] ' + msg + RESET);
    }
    static ok(tag, msg) {
        console.log('  ' + DIM + '[' + tag + ']' + RESET + ' ' + GREEN + msg + RESET);
    }
    static warn(tag, msg) {
        console.log('  ' + YELLOW + '[' + tag + '] ' + msg + RESET);
    }
    static error(tag, msg) {
        console.log('  ' + RED + '[' + tag + '] ' + msg + RESET);
    }
    static blank() {
        console.log('');
    }
    // kept for backwards compat but unused now
    static stat(_l, _v, _c) { }
    static statsBlock(_t, _i) { }
    static section(_t) { }
}
