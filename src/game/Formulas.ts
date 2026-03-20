import { Logger } from '../utils/Logger.js';
/**
 * Simple formula evaluator for stat calculations.
 * Supports basic math: +, -, *, /, parentheses, and named variables.
 * Used for HP, TP, damage, weight, etc. formulas from formulas.json.
 */
export function evaluateFormula(formula: string, vars: Record<string, number>): number {
    // Replace variable names with their values
    let expr = formula;
    // Sort by length descending so longer names are replaced first (e.g., 'max_hp' before 'hp')
    const sortedVars = Object.entries(vars).sort((a, b) => b[0].length - a[0].length);
    for (const [name, value] of sortedVars) {
        expr = expr.replace(new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g'), String(value));
    }

    // Evaluate the expression (safe — no user input, only server config)
    try {
        const fn = new Function(`return (${expr});`);
        const result = fn();
        return Math.floor(result);
    } catch {
        Logger.warn('CONFIG', `Formula error: ${formula} → ${expr}`);
        return 0;
    }
}

/**
 * Calculate derived stats for a character using formulas.json config.
 */
export function calculateStats(
    char: any,
    formulas: Record<string, string>,
    classBonus?: Record<string, string>,
): void {
    const vars: Record<string, number> = {
        level: char.level,
        str: char.str,
        int: char.intl,
        wis: char.wis,
        agi: char.agi,
        con: char.con,
        cha: char.cha,
        base_str: char.str,
    };

    // Calculate max HP, TP, SP
    if (formulas.hp) {
        char.maxHp = Math.max(1, evaluateFormula(formulas.hp, vars));
    }
    if (formulas.tp) {
        char.maxTp = Math.max(0, evaluateFormula(formulas.tp, vars));
    }
    if (formulas.sp) {
        char.maxSp = Math.max(0, evaluateFormula(formulas.sp, vars));
    }
    if (formulas.maxWeight) {
        char.maxWeight = Math.max(1, evaluateFormula(formulas.maxWeight, vars));
    }

    // Base damage / accuracy / evade / armor
    char.mindam = Math.max(1, evaluateFormula(formulas.minDamage || 'str', vars));
    char.maxdam = Math.max(char.mindam, evaluateFormula(formulas.maxDamage || 'str * 2', vars));
    char.accuracy = Math.max(0, evaluateFormula(formulas.accuracy || 'agi', vars));
    char.evade = Math.max(0, evaluateFormula(formulas.evade || 'agi', vars));
    char.armor = Math.max(0, evaluateFormula(formulas.armor || 'con', vars));

    // Apply class stat bonuses
    if (classBonus) {
        for (const [stat, formula] of Object.entries(classBonus)) {
            const bonus = evaluateFormula(formula, vars);
            switch (stat) {
                case 'damage':
                    char.mindam += bonus;
                    char.maxdam += bonus;
                    break;
                case 'accuracy': char.accuracy += bonus; break;
                case 'evade': char.evade += bonus; break;
                case 'armor': char.armor += bonus; break;
            }
        }
    }
}

/**
 * Calculate experience required for next level.
 */
export function expForLevel(level: number, formula: string): number {
    return evaluateFormula(formula, { level });
}

/**
 * Calculate item weight from EIF data.
 */
export function calculateWeight(inventory: any[], getItem: (id: number) => any): number {
    let total = 0;
    for (const inv of inventory) {
        const item = getItem(inv.item_id);
        if (item) {
            total += (item.weight || 0) * inv.amount;
        }
    }
    return total;
}
