import {
    MODULE_ID,
    OPT_CONNECTED_ROLL,
    OPT_MYTHIC_ROLL,
} from "../constants";
import {
    addConnectedTag,
    applyConnectedBonus,
    bumpFormula,
    getMythicProficiencyLabel,
    getMythicProficiencyValue,
    toArray,
    writeSourceRolls,
} from "../utils";
import { evaluateMythicContext, readMessageRollFlags } from "../rules/collector";
import {
    consumeForceConnected,
    consumePendingRollForActor,
    markPendingConnectedReroll,
} from "../state";
import { setMythicMessageFlags, type MythicMessageFlags } from "./message-flags";
import { logMinD20 } from "../logger";
import { recomputeDegreeOfSuccess } from "./degree-recompute";
import { handleRerollPhase } from "./reroll-phase";
import type { CheckMessageLike } from "./types";

// ═══════════════════════════════════════════════════════════════
// Roll option injection
// ═══════════════════════════════════════════════════════════════

function injectOptions(message: CheckMessageLike, opts: string[]): void {
    if (opts.length === 0) return;

    const srcPf2e = (message as any)._source?.flags?.pf2e ?? {};
    const ctxOpts = toArray<string>(srcPf2e.context?.options).slice();
    let changed = false;
    for (const o of opts) {
        if (!ctxOpts.includes(o)) {
            ctxOpts.push(o);
            changed = true;
        }
    }
    if (!changed) return;

    const srcFlags = (message as any)._source?.flags ?? {};
    message.updateSource({
        flags: {
            ...srcFlags,
            pf2e: {
                ...srcPf2e,
                context: { ...srcPf2e.context, options: ctxOpts },
            },
        },
    });
}

// ═══════════════════════════════════════════════════════════════
// Content HTML patching
// ═══════════════════════════════════════════════════════════════

function bumpDieFaceInContent(html: string, oldDie: number, newDie: number): string {
    let out = html;
    out = out.replace(
        new RegExp(`(<li class="roll die d20[^"]*">)${oldDie}(</li>)`),
        `$1${newDie}$2`,
    );
    out = out.replace(
        new RegExp(`(<span class="part-total">)${oldDie}(</span>)`),
        `$1${newDie}$2`,
    );
    return out;
}

function bumpFormulaInContent(html: string, delta: number): string {
    return html.replace(
        /(<div class="dice-formula">)([^<]+)(<\/div>)/,
        (_, open, formula, close) => `${open}${bumpFormula(formula, delta)}${close}`,
    );
}

function bumpTotalInContent(html: string, delta: number): string {
    return html.replace(
        /(<h4 class="dice-total">)(\d+)/,
        (_, open, n) => `${open}${parseInt(n, 10) + delta}`,
    );
}

// ═══════════════════════════════════════════════════════════════
// Mythic proficiency modifier injection
// ═══════════════════════════════════════════════════════════════

function applyMythicProficiencyModifier(m: CheckMessageLike): number {
    const actor = (m.actor ?? m.speakerActor) as CharacterPF2e | null;
    if (!actor || !actor.isOfType?.("character", "npc")) return 0;

    const mythicValue = getMythicProficiencyValue(actor);
    const label = getMythicProficiencyLabel();
    const src = (m as any)._source;

    const modifiers: any[] = src?.flags?.pf2e?.modifiers;
    if (!Array.isArray(modifiers)) return 0;

    const proficiency = modifiers.find(
        (mod: any) => mod?.type === "proficiency" && mod.enabled !== false,
    );
    if (!proficiency) {
        console.warn(
            `${MODULE_ID} | Mythic badge: no proficiency modifier in flags`,
            modifiers,
        );
        return 0;
    }

    const delta = mythicValue - proficiency.modifier;

    if (delta !== 0) {
        proficiency.modifier = mythicValue;
        proficiency.label = label;
    }

    const srcRolls: any[] = src?.rolls;
    if (Array.isArray(srcRolls)) {
        const updated = srcRolls.map((r: any) => {
            let parsed: any;
            try {
                parsed =
                    typeof r === "string" ? JSON.parse(r) : foundry.utils.deepClone(r);
            } catch {
                return r;
            }

            if (delta !== 0) {
                if (typeof parsed.total === "number") parsed.total += delta;
                else if (typeof parsed._total === "number") parsed._total += delta;

                const formulaKey =
                    typeof parsed.formula === "string"
                        ? "formula"
                        : typeof parsed._formula === "string"
                          ? "_formula"
                          : null;
                if (formulaKey) {
                    parsed[formulaKey] = bumpFormula(parsed[formulaKey], delta);
                }

                if (parsed.options && typeof parsed.options.totalModifier === "number") {
                    parsed.options.totalModifier += delta;
                }
            }

            if (parsed.options) parsed.options.mythicUpgraded = true;

            return typeof r === "string" ? JSON.stringify(parsed) : parsed;
        });
        (m as any).updateSource({ rolls: updated });
        delete (m as any)._rolls;
    }

    return delta;
}

// ═══════════════════════════════════════════════════════════════
// Connected bonus (message-level wrapper around utils.applyConnectedBonus)
// ═══════════════════════════════════════════════════════════════

interface ConnectedApplyResult {
    bonusApplied: boolean;
    isNat1: boolean;
    dieValue: number | null;
    originalDieValue: number | null;
}

function applyConnectedBonusToMessage(m: CheckMessageLike): ConnectedApplyResult {
    const rolls: any[] = m.rolls;
    if (!Array.isArray(rolls) || rolls.length === 0) {
        return {
            bonusApplied: false,
            isNat1: false,
            dieValue: null,
            originalDieValue: null,
        };
    }

    let bonusApplied = false;
    let isNat1 = false;
    let dieValue: number | null = null;
    let originalDieValue: number | null = null;
    const serialized: any[] = [];

    for (const roll of rolls) {
        try {
            const res = applyConnectedBonus(roll);
            if (!res.found) {
                console.warn(`${MODULE_ID} | Connected roll: d20 not found`, roll);
            } else {
                if (res.dieValue !== null) dieValue = res.dieValue;
                if (res.originalDieValue !== null) {
                    originalDieValue = res.originalDieValue;
                }
                if (res.bonusApplied) {
                    bonusApplied = true;
                    logMinD20(
                        `${MODULE_ID} | Connected roll: die ${res.originalDieValue}→${res.dieValue}, +10 to total`,
                        roll,
                    );
                } else {
                    logMinD20(
                        `${MODULE_ID} | Connected roll: die=${res.dieValue}, no change (11-20)`,
                        roll,
                    );
                }
                if (res.isNat1) isNat1 = true;
            }
        } catch (err) {
            console.warn(`${MODULE_ID} | Connected roll: bonus failed`, err);
        }
        try {
            serialized.push(roll.toJSON());
        } catch (err) {
            console.warn(`${MODULE_ID} | Connected roll: serialize failed`, err);
            return { bonusApplied, isNat1, dieValue, originalDieValue };
        }
    }

    if (bonusApplied) writeSourceRolls(m, serialized);

    return { bonusApplied, isNat1, dieValue, originalDieValue };
}

// ═══════════════════════════════════════════════════════════════
// preCreateChatMessage — main check handler
// ═══════════════════════════════════════════════════════════════

Hooks.on("preCreateChatMessage", (message) => {
    const m = message as CheckMessageLike;

    if (m.isDamageRoll || m.isHealingRoll) return;
    if (!m.isCheckRoll && !m.isAttackRoll) return;
    if (handleRerollPhase(m)) return;

    const actor = (m.actor ?? m.speakerActor) as ActorPF2e | null;
    const pendingKind = actor ? consumePendingRollForActor(actor.id) : null;

    const forceConnected = consumeForceConnected();
    const effectiveForceConnected = pendingKind !== "mythic" && forceConnected;

    const rollFlags = readMessageRollFlags(m);
    const fromRE = evaluateMythicContext(actor, m);

    const isMythic =
        rollFlags.mythic ||
        fromRE.mythic ||
        pendingKind === "mythic" ||
        pendingKind === "connected" ||
        effectiveForceConnected;

    const isConnected =
        rollFlags.connected ||
        fromRE.connected ||
        pendingKind === "connected" ||
        effectiveForceConnected;

    if (!isMythic && !isConnected) return;

    let totalDelta = 0;
    let formulaDelta = 0;
    let dieChange: { oldDie: number; newDie: number } | null = null;

    if (isConnected) {
        const res = applyConnectedBonusToMessage(m);
        if (res.bonusApplied) {
            totalDelta += 10;
            if (res.originalDieValue !== null && res.dieValue !== null) {
                dieChange = { oldDie: res.originalDieValue, newDie: res.dieValue };
            }
        }
    }

    if (
        pendingKind === "mythic" ||
        pendingKind === "connected" ||
        effectiveForceConnected
    ) {
        const profDelta = applyMythicProficiencyModifier(m);
        if (profDelta > 0) {
            totalDelta += profDelta;
            formulaDelta += profDelta;
        }
    }

    if (effectiveForceConnected) markPendingConnectedReroll();

    // Content HTML — die face, formula, total
    if (totalDelta > 0 || dieChange) {
        const content = (m as any)._source?.content;
        if (typeof content === "string") {
            let updated = content;
            if (dieChange) {
                updated = bumpDieFaceInContent(updated, dieChange.oldDie, dieChange.newDie);
            }
            if (formulaDelta > 0) updated = bumpFormulaInContent(updated, formulaDelta);
            if (totalDelta > 0) updated = bumpTotalInContent(updated, totalDelta);
            if (updated !== content) (m as any).updateSource({ content: updated });
        }
    }

    // Flavor tag "Connected".
    if (isConnected) {
        const srcFlavor = (m as any)._source?.flavor;
        if (typeof srcFlavor === "string") {
            const newFlavor = addConnectedTag(srcFlavor);
            if (newFlavor !== srcFlavor) (m as any).updateSource({ flavor: newFlavor });
        }
    }

    if (totalDelta > 0) {
        try {
            recomputeDegreeOfSuccess(m);
        } catch (err) {
            console.warn(`${MODULE_ID} | recompute DoS failed`, err);
        }
    }

    const toAdd: string[] = [];
    if (isMythic && !rollFlags.mythic) toAdd.push(OPT_MYTHIC_ROLL);
    if (isConnected && !rollFlags.connected) toAdd.push(OPT_CONNECTED_ROLL);
    injectOptions(m, toAdd);

    const flagPatch: Partial<MythicMessageFlags> = {};
    if (isMythic) flagPatch.mythicRoll = true;
    if (isConnected) flagPatch.connectedRoll = true;
    setMythicMessageFlags(m, flagPatch);
});