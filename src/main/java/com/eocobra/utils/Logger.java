package com.eocobra.utils;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;

/**
 * Colored console logger with ANSI formatting.
 */
public final class Logger {
    private static final String RESET = "\033[0m";
    private static final String BOLD = "\033[1m";
    private static final String DIM = "\033[2m";
    private static final String RED = "\033[31m";
    private static final String GREEN = "\033[32m";
    private static final String YELLOW = "\033[33m";
    private static final String BLUE = "\033[34m";
    private static final String MAGENTA = "\033[35m";
    private static final String CYAN = "\033[36m";
    private static final String WHITE = "\033[37m";
    private static final String GRAY = "\033[90m";
    private static final DateTimeFormatter TIME_FMT = DateTimeFormatter.ofPattern("HH:mm:ss");

    private Logger() {
    }

    private static String timestamp() {
        return LocalDateTime.now().format(TIME_FMT);
    }

    public static void log(String tag, String msg) {
        System.out.printf("%s%s %s[%s]%s %s%n", DIM, timestamp(), CYAN, tag, RESET, msg);
    }

    public static void ok(String tag, String msg) {
        System.out.printf("%s%s %s[%s]%s %s%s%n", DIM, timestamp(), GREEN, tag, RESET, msg, RESET);
    }

    public static void warn(String tag, String msg) {
        System.out.printf("%s%s %s[%s]%s %s%s%n", DIM, timestamp(), YELLOW, tag, RESET, msg, RESET);
    }

    public static void error(String tag, String msg) {
        System.out.printf("%s%s %s[%s]%s %s%s%n", DIM, timestamp(), RED, tag, RESET, msg, RESET);
    }

    public static void dim(String tag, String msg) {
        System.out.printf("%s%s [%s] %s%s%n", DIM, timestamp(), tag, msg, RESET);
    }

    public static void banner() {
        System.out.println(BOLD + GREEN);
        System.out.println("  ███████╗ ██████╗  ██████╗ ██████╗ ██████╗ ██████╗  █████╗ ");
        System.out.println("  ██╔════╝██╔═══██╗██╔════╝██╔═══██╗██╔══██╗██╔══██╗██╔══██╗");
        System.out.println("  █████╗  ██║   ██║██║     ██║   ██║██████╔╝██████╔╝███████║");
        System.out.println("  ██╔══╝  ██║   ██║██║     ██║   ██║██╔══██╗██╔══██╗██╔══██║");
        System.out.println("  ███████╗╚██████╔╝╚██████╗╚██████╔╝██████╔╝██║  ██║██║  ██║");
        System.out.println("  ╚══════╝ ╚═════╝  ╚═════╝ ╚═════╝ ╚═════╝ ╚═╝  ╚═╝╚═╝  ╚═╝");
        System.out.println(RESET + DIM + "  Endless Online Server Emulator — Java Edition" + RESET);
        System.out.println();
    }

    public static void ready(String host, int port, int tickRate, int pingRate) {
        System.out.printf("%s%s══════════════════════════════════════════════════════════════%s%n", BOLD, GREEN, RESET);
        System.out.printf("  %s%sServer ready%s — %s:%d  tick=%dms  ping=%dms%n", BOLD, GREEN, RESET, host, port,
                tickRate, pingRate);
        System.out.printf("%s%s══════════════════════════════════════════════════════════════%s%n%n", BOLD, GREEN,
                RESET);
    }

    public static void startupSection(String title, String[][] entries) {
        System.out.printf("  %s%s─── %s ───%s%n", BOLD, BLUE, title, RESET);
        for (String[] e : entries) {
            System.out.printf("    %s%-20s%s %s%s%n", DIM, e[0], RESET, e[1], RESET);
        }
        System.out.println();
    }

    public static void shutdownBanner(int savedCount) {
        System.out.println();
        System.out.printf("  %s%s═══ SHUTDOWN ═══%s%n", BOLD, RED, RESET);
        System.out.printf("  Saved %d character(s). Goodbye.%n%n", savedCount);
    }
}
