package com.eocobra.game;

import com.eocobra.utils.Logger;
import javax.script.ScriptEngine;
import javax.script.ScriptEngineManager;
import java.util.*;

/**
 * Simple formula evaluator for stat calculations.
 */
public final class Formulas {
    private static final ScriptEngine ENGINE;
    static {
        ScriptEngine e;
        try {
            e = new ScriptEngineManager().getEngineByName("js");
        } catch (Exception ex) {
            e = null;
        }
        ENGINE = e;
    }

    private Formulas() {
    }

    public static int evaluateFormula(String formula, Map<String, Integer> vars) {
        if (formula == null || formula.isEmpty())
            return 0;
        String expr = formula;
        // Sort by length descending so longer names are replaced first
        List<Map.Entry<String, Integer>> sorted = new ArrayList<>(vars.entrySet());
        sorted.sort((a, b) -> b.getKey().length() - a.getKey().length());
        for (var entry : sorted) {
            expr = expr.replaceAll("\\b" + java.util.regex.Pattern.quote(entry.getKey()) + "\\b",
                    String.valueOf(entry.getValue()));
        }
        try {
            // Simple expression evaluator using JavaScript engine or manual parsing
            if (ENGINE != null) {
                Object result = ENGINE.eval(expr);
                if (result instanceof Number n)
                    return (int) Math.floor(n.doubleValue());
            }
            // Fallback: try simple numeric parse
            return (int) Math.floor(Double.parseDouble(expr));
        } catch (Exception e) {
            Logger.warn("CONFIG", "Formula error: " + formula + " → " + expr);
            return 0;
        }
    }

    @SuppressWarnings("unchecked")
    public static void calculateStats(Map<String, Object> character, Map<String, Object> formulas,
            Map<String, Object> classBonus) {
        Map<String, Integer> vars = new HashMap<>();
        vars.put("level", getInt(character, "level"));
        vars.put("str", getInt(character, "str"));
        vars.put("int", getInt(character, "intl"));
        vars.put("wis", getInt(character, "wis"));
        vars.put("agi", getInt(character, "agi"));
        vars.put("con", getInt(character, "con"));
        vars.put("cha", getInt(character, "cha"));
        vars.put("base_str", getInt(character, "str"));

        if (formulas.containsKey("hp")) {
            character.put("maxHp", Math.max(1, evaluateFormula((String) formulas.get("hp"), vars)));
        }
        if (formulas.containsKey("tp")) {
            character.put("maxTp", Math.max(0, evaluateFormula((String) formulas.get("tp"), vars)));
        }
        if (formulas.containsKey("sp")) {
            character.put("maxSp", Math.max(0, evaluateFormula((String) formulas.get("sp"), vars)));
        }
        if (formulas.containsKey("maxWeight")) {
            character.put("maxWeight", Math.max(1, evaluateFormula((String) formulas.get("maxWeight"), vars)));
        }

        int mindam = Math.max(1, evaluateFormula((String) formulas.getOrDefault("minDamage", "str"), vars));
        int maxdam = Math.max(mindam, evaluateFormula((String) formulas.getOrDefault("maxDamage", "str * 2"), vars));
        int accuracy = Math.max(0, evaluateFormula((String) formulas.getOrDefault("accuracy", "agi"), vars));
        int evade = Math.max(0, evaluateFormula((String) formulas.getOrDefault("evade", "agi"), vars));
        int armor = Math.max(0, evaluateFormula((String) formulas.getOrDefault("armor", "con"), vars));

        character.put("mindam", mindam);
        character.put("maxdam", maxdam);
        character.put("accuracy", accuracy);
        character.put("evade", evade);
        character.put("armor", armor);

        if (classBonus != null) {
            for (var entry : classBonus.entrySet()) {
                int bonus = evaluateFormula((String) entry.getValue(), vars);
                switch (entry.getKey()) {
                    case "damage" -> {
                        character.put("mindam", getInt(character, "mindam") + bonus);
                        character.put("maxdam", getInt(character, "maxdam") + bonus);
                    }
                    case "accuracy" -> character.put("accuracy", getInt(character, "accuracy") + bonus);
                    case "evade" -> character.put("evade", getInt(character, "evade") + bonus);
                    case "armor" -> character.put("armor", getInt(character, "armor") + bonus);
                }
            }
        }
    }

    public static int expForLevel(int level, String formula) {
        return evaluateFormula(formula, Map.of("level", level));
    }

    public static int calculateWeight(List<Map<String, Object>> inventory,
            java.util.function.Function<Integer, Map<String, Object>> getItem) {
        int total = 0;
        for (var inv : inventory) {
            int itemId = inv.get("item_id") instanceof Number n ? n.intValue() : 0;
            int amount = inv.get("amount") instanceof Number n ? n.intValue() : 0;
            var item = getItem.apply(itemId);
            if (item != null) {
                int weight = item.get("weight") instanceof Number n ? n.intValue() : 0;
                total += weight * amount;
            }
        }
        return total;
    }

    private static int getInt(Map<String, Object> m, String key) {
        Object v = m.get(key);
        if (v instanceof Number n)
            return n.intValue();
        return 0;
    }
}
