package com.eocobra;

import com.eocobra.net.EOServer;
import com.eocobra.net.EOClient;
import com.eocobra.net.ClientState;
import com.eocobra.utils.Logger;
import com.google.gson.Gson;
import com.google.gson.JsonObject;
import dev.cirras.data.EoWriter;
import dev.cirras.protocol.net.PacketAction;
import dev.cirras.protocol.net.PacketFamily;

import java.io.*;
import java.nio.file.*;

/**
 * EOCobra — Endless Online Server Emulator (Java Edition)
 */
public class Main {
    public static void main(String[] args) {
        Logger.banner();

        Path configPath = Path.of("config", "config.json");
        JsonObject config;
        try {
            String json = Files.readString(configPath);
            config = new Gson().fromJson(json, JsonObject.class);
        } catch (IOException e) {
            Logger.error("BOOT", "Failed to read config: " + e.getMessage());
            return;
        }

        EOServer server = new EOServer(config);

        // Shutdown hook
        Runtime.getRuntime().addShutdownHook(new Thread(server::shutdown));

        // Stdin reader for dashboard commands
        Thread stdinThread = new Thread(() -> {
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(System.in))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    String text = line.trim();
                    if (text.isEmpty())
                        continue;

                    if (text.startsWith("$")) {
                        String cmd = text.substring(1).trim();
                        Logger.log("DASHBOARD", "Admin command: $" + cmd);
                        String[] parts = cmd.split(" ");
                        String name = parts[0].toLowerCase();
                        switch (name) {
                            case "shutdown", "exit" -> server.shutdown();
                            case "announce", "ann" -> {
                                String msg = String.join(" ", java.util.Arrays.copyOfRange(parts, 1, parts.length));
                                if (!msg.isEmpty())
                                    broadcastAnnounce("Server", msg, server);
                            }
                            case "kick" -> {
                                if (parts.length > 1) {
                                    String target = parts[1].toLowerCase();
                                    for (EOClient c : server.getClients().values()) {
                                        if (c.character != null && target
                                                .equals(String.valueOf(c.character.get("name")).toLowerCase())) {
                                            Logger.log("DASHBOARD", "Kicking " + target);
                                            c.close();
                                            break;
                                        }
                                    }
                                }
                            }
                            case "online", "who" -> {
                                var names = new java.util.ArrayList<String>();
                                for (EOClient c : server.getClients().values()) {
                                    if (c.state == ClientState.PLAYING && c.character != null) {
                                        names.add(String.valueOf(c.character.get("name")));
                                    }
                                }
                                Logger.log("DASHBOARD", "Online (" + names.size() + "): "
                                        + (names.isEmpty() ? "none" : String.join(", ", names)));
                            }
                            default -> Logger.log("DASHBOARD", "Unknown command: $" + cmd);
                        }
                    } else {
                        Logger.log("DASHBOARD", "Broadcasting: " + text);
                        broadcastServerMessage(text, server);
                    }
                }
            } catch (IOException ignored) {
            }
        }, "stdin-reader");
        stdinThread.setDaemon(true);
        stdinThread.start();

        // Start server (blocks on NIO selector loop)
        server.start();
    }

    private static void broadcastServerMessage(String message, EOServer server) {
        for (EOClient client : server.getClients().values()) {
            if (client.state != ClientState.PLAYING)
                continue;
            EoWriter writer = new EoWriter();
            writer.addByte(PacketAction.SERVER.asInteger());
            writer.addByte(PacketFamily.TALK.asInteger());
            writer.addString(message);
            client.send(writer);
        }
    }

    private static void broadcastAnnounce(String from, String message, EOServer server) {
        for (EOClient client : server.getClients().values()) {
            if (client.state != ClientState.PLAYING)
                continue;
            EoWriter writer = new EoWriter();
            writer.addByte(PacketAction.ANNOUNCE.asInteger());
            writer.addByte(PacketFamily.TALK.asInteger());
            writer.addString(from);
            writer.addByte(255);
            writer.addString(message);
            client.send(writer);
        }
    }
}
