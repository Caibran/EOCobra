package com.eocobra.game;

import com.eocobra.utils.Logger;
import dev.cirras.data.EoReader;
import dev.cirras.protocol.map.Emf;
import dev.cirras.protocol.pub.*;

import java.io.IOException;
import java.nio.file.*;
import java.util.*;

/**
 * Game data file loader.
 * Loads EIF, ENF, ESF, ECF pub files and EMF map files.
 */
public class GameData {
    private Eif eif;
    private Enf enf;
    private Esf esf;
    private Ecf ecf;
    private final Map<Integer, Emf> maps = new HashMap<>();
    private byte[] eifData = new byte[0];
    private byte[] enfData = new byte[0];
    private byte[] esfData = new byte[0];
    private byte[] ecfData = new byte[0];
    private final String pubDir;
    private final String mapsDir;

    public GameData(String pubDir, String mapsDir) {
        this.pubDir = pubDir;
        this.mapsDir = mapsDir;
    }

    public void loadPubFiles() {
        loadEIF();
        loadENF();
        loadESF();
        loadECF();
    }

    private void loadEIF() {
        Path p = Path.of(pubDir, "dat001.eif");
        if (!Files.exists(p)) {
            Logger.warn("DATA", "EIF not found: " + p);
            return;
        }
        try {
            eifData = Files.readAllBytes(p);
            eif = Eif.deserialize(new EoReader(eifData));
        } catch (IOException e) {
            Logger.error("DATA", "EIF load error: " + e.getMessage());
        }
    }

    private void loadENF() {
        Path p = Path.of(pubDir, "dtn001.enf");
        if (!Files.exists(p)) {
            Logger.warn("DATA", "ENF not found: " + p);
            return;
        }
        try {
            enfData = Files.readAllBytes(p);
            enf = Enf.deserialize(new EoReader(enfData));
        } catch (IOException e) {
            Logger.error("DATA", "ENF load error: " + e.getMessage());
        }
    }

    private void loadESF() {
        Path p = Path.of(pubDir, "dsl001.esf");
        if (!Files.exists(p)) {
            Logger.warn("DATA", "ESF not found: " + p);
            return;
        }
        try {
            esfData = Files.readAllBytes(p);
            esf = Esf.deserialize(new EoReader(esfData));
        } catch (IOException e) {
            Logger.error("DATA", "ESF load error: " + e.getMessage());
        }
    }

    private void loadECF() {
        Path p = Path.of(pubDir, "dat001.ecf");
        if (!Files.exists(p)) {
            Logger.warn("DATA", "ECF not found: " + p);
            return;
        }
        try {
            ecfData = Files.readAllBytes(p);
            ecf = Ecf.deserialize(new EoReader(ecfData));
        } catch (IOException e) {
            Logger.error("DATA", "ECF load error: " + e.getMessage());
        }
    }

    public Emf loadMap(int mapId) {
        if (maps.containsKey(mapId))
            return maps.get(mapId);
        String fileName = String.format("%05d.emf", mapId);
        Path p = Path.of(mapsDir, fileName);
        if (!Files.exists(p)) {
            Logger.warn("DATA", "Map not found: " + p);
            return null;
        }
        try {
            byte[] data = Files.readAllBytes(p);
            Emf emf = Emf.deserialize(new EoReader(data));
            maps.put(mapId, emf);
            return emf;
        } catch (IOException e) {
            Logger.error("DATA", "Map load error: " + e.getMessage());
            return null;
        }
    }

    public byte[] getMapBytes(int mapId) {
        String fileName = String.format("%05d.emf", mapId);
        Path p = Path.of(mapsDir, fileName);
        if (!Files.exists(p))
            return null;
        try {
            return Files.readAllBytes(p);
        } catch (IOException e) {
            return null;
        }
    }

    public EifRecord getItem(int id) {
        if (eif == null || id < 1 || id > eif.getItems().size())
            return null;
        return eif.getItems().get(id - 1);
    }

    public EnfRecord getNpc(int id) {
        if (enf == null || id < 1 || id > enf.getNpcs().size())
            return null;
        return enf.getNpcs().get(id - 1);
    }

    public EsfRecord getSpell(int id) {
        if (esf == null || id < 1 || id > esf.getSkills().size())
            return null;
        return esf.getSkills().get(id - 1);
    }

    public EcfRecord getClass(int id) {
        if (ecf == null || id < 1 || id > ecf.getClasses().size())
            return null;
        return ecf.getClasses().get(id - 1);
    }

    // Counts
    public int getEifCount() {
        return eif != null ? eif.getItems().size() : 0;
    }

    public int getEnfCount() {
        return enf != null ? enf.getNpcs().size() : 0;
    }

    public int getEsfCount() {
        return esf != null ? esf.getSkills().size() : 0;
    }

    public int getEcfCount() {
        return ecf != null ? ecf.getClasses().size() : 0;
    }

    // Raw data getters
    public byte[] getEifData() {
        return eifData;
    }

    public byte[] getEnfData() {
        return enfData;
    }

    public byte[] getEsfData() {
        return esfData;
    }

    public byte[] getEcfData() {
        return ecfData;
    }
}
