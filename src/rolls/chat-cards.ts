import { MIN_D20, MODULE_ID, OPT_CONNECTED_ROLL, OPT_MYTHIC_ROLL, RESOURCE_SLUG } from "../constants";
import {
    extractAllRollOptions,
    hasMythicPoints,
    rootOf,
    toArray,
} from "../utils";
import { evaluateMythicContext, readMessageRollFlags } from "../rules/collector";
import {
    clearForceConnected,
    consumePendingRollForActor,
    consumeForceConnected,
    markForceConnected,
    markPendingConnectedReroll,
} from "../state";
import {
    getMythicMessageFlags,
    setMythicMessageFlags,
    type MythicMessageFlags,
} from "./message-flags";
import { raiseD20ToMin, writeSourceRolls } from "../utils";
import { logMinD20 } from "../logger";

type CheckMessageLike = ChatMessagePF2e & {
    isAttackRoll?: boolean;
    isHealingRoll?: boolean;
    isReroll?: boolean;
};

export type RerollHookResource =
    | { slug: string; value: number; label: string }
    | undefined;

export type RerollHookOptions = {
    keep?: "new" | "higher" | "lower";
};

// ═══════════════════════════════════════════════════════════════
// Context menu: "Reroll as Connected"
// ═══════════════════════════════════════════════════════════════

Hooks.on("getChatMessageContextOptions", (_chatLog, options) => {
    const mythicIndex = options.findIndex((opt: any) => {
        if (opt.icon?.includes("fa-circle-m")) return true;
        const label = opt.label ?? "";
        return (
            label === game.i18n.localize("PF2E.RerollMenu.MythicPoint") ||
            label === "Reroll using a Mythic Point"
        );
    });
    if (mythicIndex === -1) return;

    options.splice(mythicIndex + 1, 0, {
        label: "Reroll as Connected",
        icon: "fa-solid fa-circle-c",
        visible: (li: HTMLElement) => {
            const message = game.messages.get(li.dataset.messageId ?? "");
            if (!message) return false;
            if (!(message as any).isCheckRoll) return false;
            if ((message as any).isReroll) return false;
            return true;
        },
        onClick: async (_event: Event, li: HTMLElement) => {
            const message = game.messages.get(li.dataset.messageId ?? "");
            if (!message || !(message as any).isCheckRoll || (message as any).isReroll) {
                return;
            }

            const actor = (message as any).speakerActor as CharacterPF2e | null;
            if (!actor) {
                ui.notifications.error("Reroll as Connected: could not determine the actor.");
                return;
            }
            if (!hasMythicPoints(actor)) {
                ui.notifications.warn(
                    "Reroll as Connected: not enough Mythic Points. Reroll cancelled.",
                );
                return;
            }

            markForceConnected();
            try {
                await game.pf2e.Check.rerollFromMessage(message, {
                    resource: RESOURCE_SLUG,
                    keep: "new",
                } as any);
            } catch (err) {
                console.error(`${MODULE_ID} | Mythic reroll failed:`, err);
                ui.notifications.error(
                    "Reroll as Connected failed. See console for details.",
                );
            } finally {
                clearForceConnected();
            }
        },
    } as any);
});

// ═══════════════════════════════════════════════════════════════
// Reroll branch
// ═══════════════════════════════════════════════════════════════

function handleRerollPhase(message: CheckMessageLike): boolean {
    if (!message.isReroll) return false;

    const isConnectedReroll = message.rolls?.some(
        (r) => (r.options as any)?.mythicConnectedReroll,
    );
    if (isConnectedReroll) {
        setMythicMessageFlags(message, { connectedReroll: true });
    }
    return true;
}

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
// Mythic proficiency injection (Toolbelt-routed base rolls)
// ═══════════════════════════════════════════════════════════════

function bumpFormula(formula: string, delta: number): string {
    const m = /^(.*?)\s*([+-])\s*(\d+)$/.exec(formula);
    if (!m) return formula;
    const num = parseInt(m[3], 10) * (m[2] === "-" ? -1 : 1) + delta;
    return `${m[1]} ${num >= 0 ? "+" : "-"} ${Math.abs(num)}`;
}

function bumpContentHtml(html: string, delta: number): string {
    let out = html;
    out = out.replace(
        /(<div class="dice-formula">)([^<]+)(<\/div>)/,
        (_, open, formula, close) => `${open}${bumpFormula(formula, delta)}${close}`,
    );
    out = out.replace(
        /(<h4 class="dice-total">)(\d+)/,
        (_, open, n) => `${open}${parseInt(n, 10) + delta}`,
    );
    return out;
}

function bumpFlavorHtml(html: string, mythicValue: number): string {
    return html.replace(
        /(<span[^>]*data-slug="proficiency"[^>]*>)([^<]*)(<\/span>)/,
        (_, open, _old, close) => `${open}Mythic +${mythicValue}${close}`,
    );
}

function applyMythicProficiencyModifier(m: CheckMessageLike): boolean {
    const actor = (m.actor ?? m.speakerActor) as CharacterPF2e | null;
    if (!actor || !actor.isOfType?.("character", "npc")) return false;

    const mythicValue = 10 + actor.level;
    const src = (m as any)._source;

    const modifiers: any[] = src?.flags?.pf2e?.modifiers;
    if (!Array.isArray(modifiers)) return false;

    const proficiency = modifiers.find(
        (mod: any) => mod?.type === "proficiency" && mod.enabled !== false,
    );
    if (!proficiency) {
        console.warn(`${MODULE_ID} | Mythic badge: no proficiency modifier in flags`, modifiers);
        return false;
    }

    const delta = mythicValue - proficiency.modifier;
    if (delta === 0) return false;

    proficiency.modifier = mythicValue;
    proficiency.label = "Mythic";

    const srcRolls: any[] = src?.rolls;
    if (Array.isArray(srcRolls)) {
        const updated = srcRolls.map((r: any) => {
            let parsed: any;
            try {
                parsed = typeof r === "string" ? JSON.parse(r) : foundry.utils.deepClone(r);
            } catch {
                return r;
            }

            if (typeof parsed.total === "number") parsed.total += delta;
            else if (typeof parsed._total === "number") parsed._total += delta;

            const formulaKey =
                typeof parsed.formula === "string" ? "formula" :
                typeof parsed._formula === "string" ? "_formula" : null;
            if (formulaKey) parsed[formulaKey] = bumpFormula(parsed[formulaKey], delta);

            if (parsed.options && typeof parsed.options.totalModifier === "number") {
                parsed.options.totalModifier += delta;
            }

            return typeof r === "string" ? JSON.stringify(parsed) : parsed;
        });
        (m as any).updateSource({ rolls: updated });
        delete (m as any)._rolls;
    }

    if (typeof src.content === "string") {
        (m as any).updateSource({ content: bumpContentHtml(src.content, delta) });
    }
    if (typeof src.flavor === "string") {
        (m as any).updateSource({ flavor: bumpFlavorHtml(src.flavor, mythicValue) });
    }

    return true;
}

// ═══════════════════════════════════════════════════════════════
// Degree-of-success recomputation
// ═══════════════════════════════════════════════════════════════

const DOS_KEYS = ["criticalFailure", "failure", "success", "criticalSuccess"] as const;

function computeDegree(
    rollTotal: number,
    dieResult: number,
    dcValue: number,
    dosAdjustments: any,
): { value: number; unadjusted: number } {
    let base: number;
    if (rollTotal - dcValue >= 10) base = 3;
    else if (dcValue - rollTotal >= 10) base = 0;
    else if (rollTotal >= dcValue) base = 2;
    else base = 1;

    const unadjusted =
        dieResult === 20 ? Math.min(base + 1, 3) :
        dieResult === 1  ? Math.max(base - 1, 0) :
        base;

    let value = unadjusted;
    if (dosAdjustments) {
        for (const key of ["all", DOS_KEYS[unadjusted]] as const) {
            const adj = dosAdjustments[key];
            if (!adj?.amount) continue;
            if (unadjusted === 3 && adj.amount === 1) break;
            if (unadjusted === 0 && adj.amount === -1) break;
            if (typeof adj.amount === "number") {
                value = Math.max(0, Math.min(3, unadjusted + adj.amount));
            } else {
                const idx = DOS_KEYS.indexOf(adj.amount);
                if (idx >= 0) value = idx;
            }
            break;
        }
    }
    return { value, unadjusted };
}

function recomputeDegreeOfSuccess(m: any): void {
    const src = (m as any)._source;
    const ctx = src?.flags?.pf2e?.context;
    if (!ctx?.dc) return;

    const rolls: any[] = m.rolls;
    if (!Array.isArray(rolls) || rolls.length === 0) return;

    const roll = rolls[0];
    const die = roll.dice?.find(
        (d: any) => d instanceof foundry.dice.terms.Die && d.faces === 20,
    );
    const dieResult =
        die?.results?.find((r: any) => r.active && !r.discarded)?.result ?? 1;

    const { value, unadjusted } = computeDegree(
        roll.total, dieResult, ctx.dc.value, ctx.dosAdjustments,
    );

    const newOutcome = DOS_KEYS[value];
    const newUnadjusted = DOS_KEYS[unadjusted];
    const newSlug = newOutcome.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase();

    for (const r of rolls) {
        if (r.options) r.options.degreeOfSuccess = value;
    }
    const serialized = rolls.map((r: any) => JSON.stringify(r.toJSON()));

    let newFlavor = src.flavor;
    if (typeof newFlavor === "string") {
        const scope = ctx.dc.scope === "attack" ? "Attack" : "Check";
        const newLabel = game.i18n.localize(
            `PF2E.Check.Result.Degree.${scope}.${newOutcome}`,
        );
        const offsetStr = new Intl.NumberFormat(game.i18n.lang, {
            maximumFractionDigits: 0,
            signDisplay: "always",
            useGrouping: false,
        }).format(roll.total - ctx.dc.value);

        newFlavor = newFlavor.replace(
            /<div class="result degree-of-success">([\s\S]*?)<\/div>/,
            (match, inner) => {
                let i = inner.replace(
                    /<span class="(?:critical-failure|criticalFailure|failure|success|critical-success|criticalSuccess)">[^<]*<\/span>/,
                    `<span class="${newOutcome}">${newLabel}</span>`,
                );
                i = i.replace(
                    /(<span data-whose="opposer">[^<]*?)[+-]\d+/,
                    `$1${offsetStr}`,
                );
                return `<div class="result degree-of-success">${i}</div>`;
            },
        );
    }

    m.updateSource({
        rolls: serialized,
        flavor: newFlavor,
        flags: {
            ...src.flags,
            pf2e: {
                ...src.flags.pf2e,
                context: {
                    ...ctx,
                    outcome: newOutcome,
                    unadjustedOutcome: newUnadjusted,
                },
            },
        },
    });
    delete (m as any)._rolls;
}



// ═══════════════════════════════════════════════════════════════
// preCreateChatMessage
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
    const clampedConnected = m.rolls?.some(
        (r: any) => r.options?.mythicConnectedRoll,
    );

    const isMythic =
        rollFlags.mythic ||
        fromRE.mythic ||
        pendingKind === "mythic" ||
        pendingKind === "connected" ||
        clampedConnected ||
        effectiveForceConnected;

    const isConnected =
        rollFlags.connected ||
        fromRE.connected ||
        pendingKind === "connected" ||
        clampedConnected ||
        effectiveForceConnected;

    if (!isMythic && !isConnected) return;

    let totalChanged = false;

    if (isConnected) {
        totalChanged = applyMinD20Floor(m) || totalChanged;
    }

    if (effectiveForceConnected) {
        markPendingConnectedReroll();
    }

    if (
        pendingKind === "mythic" ||
        pendingKind === "connected" ||
        effectiveForceConnected
    ) {
        totalChanged = applyMythicProficiencyModifier(m) || totalChanged;
    }

    if (totalChanged) {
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

// ═══════════════════════════════════════════════════════════════
// renderChatMessageHTML — M / C icons only
// ═══════════════════════════════════════════════════════════════

function makeRollIcon(kind: "mythic" | "connected"): HTMLElement {
    const i = document.createElement("i");
    if (kind === "mythic") {
        i.className = "fa-solid fa-circle-m reroll-indicator mythic-indicator";
        i.dataset.tooltip = "Mythic Roll";
    } else {
        i.className = "fa-solid fa-circle-c reroll-indicator connected-indicator";
        i.dataset.tooltip = "Connected Roll";
    }
    i.setAttribute("inert", "");
    return i;
}

Hooks.on("renderChatMessageHTML", (message, html) => {
    const m = message as ChatMessagePF2e;
    const root: HTMLElement = rootOf(html);
    const flags = getMythicMessageFlags(m);

    // Rerolled as Connected: render C left of the native M indicator.
    if (flags.connectedReroll) {
        const mIcon = root.querySelector<HTMLElement>(".reroll-indicator.fa-circle-m");
        const already = mIcon?.previousElementSibling?.classList?.contains(
            "connected-indicator",
        );
        if (mIcon && !already) {
            const cIcon = document.createElement("i");
            cIcon.className = mIcon.className.replace("fa-circle-m", "fa-circle-c");
            cIcon.classList.add("connected-indicator");
            cIcon.dataset.tooltip = "Rerolled as Connected";
            cIcon.setAttribute("inert", "");
            mIcon.before(cIcon);
        }
    }

    const options = extractAllRollOptions(m);
    const isConnected = !!flags.connectedRoll || options.has(OPT_CONNECTED_ROLL);
    const isMythic =
        !!flags.mythicRoll || options.has(OPT_MYTHIC_ROLL) || isConnected;

    if (!isMythic && !isConnected) return;
    if ((m as any).isReroll) return;
    if ((m as any).isDamageRoll || (m as any).isHealingRoll) return;

    const flavorText = root.querySelector<HTMLElement>(".flavor-text");
    if (!flavorText) return;
    if (flavorText.querySelector(".reroll-indicator")) return;

    if (isMythic && !flavorText.querySelector(".mythic-indicator")) {
        flavorText.prepend(makeRollIcon("mythic"));
    }
    if (isConnected && !flavorText.querySelector(".connected-indicator")) {
        flavorText.prepend(makeRollIcon("connected"));
    }
});

// ═══════════════════════════════════════════════════════════════
// min-d20 floor
// ═══════════════════════════════════════════════════════════════

function applyMinD20Floor(m: any): boolean {
    const rolls: any[] = m.rolls;
    if (!Array.isArray(rolls) || rolls.length === 0) return false;

    let changed = false;
    const serialized: any[] = [];
    for (const roll of rolls) {
        try {
            const { found, delta } = raiseD20ToMin(roll);
            if (!found) {
                console.warn(`${MODULE_ID} | Connected first roll: d20 not found`, roll);
            } else if (delta > 0) {
                changed = true;
                logMinD20(
                    `${MODULE_ID} | Connected first roll: d20 raised to ${MIN_D20} (+${delta})`,
                    roll,
                );
            } else {
                logMinD20(`${MODULE_ID} | Connected first roll: min-d20 already satisfied`, roll);
            }
        } catch (err) {
            console.warn(`${MODULE_ID} | applyMinD20Floor: raise failed`, err);
        }
        try {
            serialized.push(roll.toJSON());
        } catch (err) {
            console.warn(`${MODULE_ID} | applyMinD20Floor: serialize failed`, err);
            return false;
        }
    }
    if (changed) writeSourceRolls(m, serialized);
    return changed;
}