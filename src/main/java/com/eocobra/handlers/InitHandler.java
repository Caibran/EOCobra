package com.eocobra.handlers;

import com.eocobra.net.*;
import com.eocobra.utils.*;
import dev.cirras.data.*;
import dev.cirras.protocol.net.*;
import dev.cirras.encrypt.ServerVerificationUtils;
import dev.cirras.protocol.net.client.InitInitClientPacket;
import dev.cirras.protocol.net.server.InitInitServerPacket;
import dev.cirras.protocol.net.server.InitReply;

public final class InitHandler {
    private InitHandler() {
    }

    public static void register(PacketHandler h) {
        h.register(PacketFamily.INIT, PacketAction.INIT, InitHandler::initInit, "uninitialized", 0);
    }

    private static void initInit(EOClient client, EoReader reader) {
        var packet = InitInitClientPacket.deserialize(reader);
        client.version = packet.getVersion() != null ? packet.getVersion().getPatch() : 0;
        try {
            client.hdid = Integer.parseInt(packet.getHdid());
        } catch (NumberFormatException e) {
            client.hdid = 0;
        }

        var config = client.getServer().getConfigLoader();
        int maxPerPC = config.getInt("limits.maxConnectionsPerPC", 2);
        if (maxPerPC > 0 && client.getServer().countByHDID(client.hdid, client.remoteAddress) > maxPerPC) {
            Logger.warn("NET", "Client #" + client.id + " rejected: too many connections from HDID");
            client.close();
            return;
        }

        if (config.getBoolean("version.check", false)) {
            if (client.version < config.getInt("version.patch", 0)) {
                var reply = new InitInitServerPacket();
                reply.setReplyCode(InitReply.OUT_OF_DATE);
                client.sendPacket(reply);
                client.close();
                return;
            }
        }

        int response = ServerVerificationUtils.serverVerificationHash(packet.getChallenge());
        int emultiE = HashUtil.randInt(6, 12);
        int emultiD = HashUtil.randInt(6, 12);
        var seqStart = client.initNewSequence();

        var reply = new InitInitServerPacket();
        reply.setReplyCode(InitReply.OK);
        var okData = new InitInitServerPacket.ReplyCodeDataOk();
        okData.setSeq1(seqStart.getSeq1());
        okData.setSeq2(seqStart.getSeq2());
        okData.setServerEncryptionMultiple(emultiE);
        okData.setClientEncryptionMultiple(emultiD);
        okData.setPlayerId(client.id);
        okData.setChallengeResponse(response);
        reply.setReplyCodeData(okData);

        client.encodeMultiple = emultiE;
        client.decodeMultiple = emultiD;
        client.sendPacket(reply);
        client.state = ClientState.INITIALIZED;
        Logger.dim("NET", "Client #" + client.id + " initialized");
    }
}
