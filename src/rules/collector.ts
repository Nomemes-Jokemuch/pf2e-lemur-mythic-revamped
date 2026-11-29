import { ActorPF2e, ChatMessagePF2e } from "foundry-helpers";
import { OPT_CONNECTED_ROLL, OPT_MYTHIC_ROLL, RE_MYTHIC_ICON, RE_MYTHIC_PROFICIENCY } from "../constants";
import { extractAllRollOptions } from "../utils";
import { ruleMatchesRoll, type MythicRule } from "./matcher";

export type { MythicRule };

export function collectRulesByKey(actor: ActorPF2e, keys: string[]): MythicRule[] {
    const rules: MythicRule[] = [];
    for (const item of actor.items) {
        for (const r of (item.system?.rules ?? []) as any[]) {
            if (keys.includes(r.key)) rules.push({ ...r, item });
        }
    }
    return rules;
}

export function collectMythicProficiencyRules(actor: ActorPF2e): MythicRule[] {
    return collectRulesByKey(actor, [RE_MYTHIC_PROFICIENCY]);
}

export function collectMythicIconRules(actor: ActorPF2e): MythicRule[] {
    return collectRulesByKey(actor, [RE_MYTHIC_ICON]);
}

export function collectAllMythicRules(actor: ActorPF2e): MythicRule[] {
    return collectRulesByKey(actor, [RE_MYTHIC_PROFICIENCY, RE_MYTHIC_ICON]);
}

export interface MythicRollContext {
    mythic: boolean;
    connected: boolean;
}

export function evaluateMythicContext(
    actor: ActorPF2e | null,
    message: ChatMessagePF2e,
): MythicRollContext {
    if (!actor) return { mythic: false, connected: false };
    // Только MythicProficiency реально модифицирует ролл.
    // MythicIcon — визуальный маркер для mini-icon, не флаг броска.
    const rules = collectMythicProficiencyRules(actor);
    if (rules.length === 0) return { mythic: false, connected: false };

    const rollOptions = extractAllRollOptions(message);
    let mythic = false;
    let connected = false;

    for (const rule of rules) {
        if (!ruleMatchesRoll(rule, rollOptions)) continue;
        mythic = true;
        if (rule.connected === true) connected = true;
    }

    return { mythic, connected };
}

/**
 * Быстрая проверка: содержит ли сообщение опции mythic/connected.
 * Унифицирует работу с OPT_MYTHIC_ROLL / OPT_CONNECTED_ROLL.
 */
export function readMessageRollFlags(message: ChatMessagePF2e): MythicRollContext {
    const opts = extractAllRollOptions(message);
    return {
        mythic: opts.has(OPT_MYTHIC_ROLL),
        connected: opts.has(OPT_CONNECTED_ROLL),
    };
}