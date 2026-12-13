import { MIN_D20, MODULE_ID } from "../constants";
import { logToolbelt } from "../logger";
import { evaluateMythicContext } from "../rules/collector";
import { consumePendingRollForActor } from "../state";

const DOS_KEYS = ["criticalFailure", "failure", "success", "criticalSuccess"] as const;

interface ToolbeltRollSavePayload {
    data: any;
    message: any;
    roll: any;
    rollMessage: any;
    target: any;
}

interface PendingSaveRecord {
    mythic: boolean;
    connected: boolean;
    targetName: string;
}

const pendingSaveRecords = new Map<string, PendingSaveRecord>();

function recordKey(messageId: string, targetId: string): string {
    return `${messageId}:${targetId}`;
}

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
        dieResult === 1 ? Math.max(base - 1, 0) :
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

function processToolbeltSave(payload: ToolbeltRollSavePayload): void {
    const { data, roll, rollMessage, target, message } = payload;

    const targetActor = target?.actor ?? rollMessage?.actor;
    if (!targetActor) return;

    const pendingKind = consumePendingRollForActor(targetActor.id);
    const ctx = evaluateMythicContext(targetActor, rollMessage);

    const isMythic =
        ctx.mythic || pendingKind === "mythic" || pendingKind === "connected";
    const isConnected = ctx.connected || pendingKind === "connected";

    if (!isMythic && !isConnected) return;

    const dcValue = rollMessage?.flags?.pf2e?.context?.dc?.value;
    if (typeof dcValue !== "number") {
        logToolbelt(`${MODULE_ID} | Toolbelt save (${target.name}): no DC, skipping`);
        return;
    }

    let totalDelta = 0;
    let profChanged = false;
    let d20Changed = false;
    const beforeTotal = data.value;

    if (isMythic) {
        const pwol = game.pf2e.settings.variants.pwol.enabled;
        const mythicValue = 10 + (pwol ? 0 : targetActor.level);
        const profIdx = data.modifiers.findIndex(
            (m: any) => m.slug === "proficiency",
        );
        if (profIdx >= 0 && data.modifiers[profIdx].modifier !== mythicValue) {
            totalDelta += mythicValue - data.modifiers[profIdx].modifier;
            data.modifiers[profIdx].modifier = mythicValue;
            data.modifiers[profIdx].label =
                game.i18n.localize("PF2E.TraitMythic") || "Mythic";
            profChanged = true;
        }
    }

    if (isConnected) {
        const d20 = roll.dice?.find((d: any) => d.faces === 20);
        if (d20) {
            for (const r of d20.results) {
                if (!r.active || r.discarded) continue;
                if (r.result < MIN_D20) {
                    totalDelta += MIN_D20 - r.result;
                    r.result = MIN_D20;
                    d20Changed = true;
                }
            }
            const active = d20.results.find((r: any) => r.active && !r.discarded);
            if (active) data.die = active.result;
        }
    }

    pendingSaveRecords.set(recordKey(message.id, target.id), {
        mythic: isMythic,
        connected: isConnected,
        targetName: target.name,
    });

    if (totalDelta === 0) {
        logToolbelt(
            `${MODULE_ID} | Toolbelt save (${target.name}): ` +
            `mythic=${isMythic}, connected=${isConnected}, no change needed`,
        );
        return;
    }

    roll._total = (roll._total ?? 0) + totalDelta;
    data.value = roll._total;
    data.roll = JSON.stringify(roll.toJSON());

    const { value, unadjusted } = computeDegree(
        roll._total,
        data.die,
        dcValue,
        rollMessage?.flags?.pf2e?.context?.dosAdjustments,
    );
    data.success = DOS_KEYS[value];
    data.unadjustedOutcome = DOS_KEYS[unadjusted];

    logToolbelt(
        `${MODULE_ID} | Toolbelt save (${target.name}): ` +
        `mythic=${isMythic}, connected=${isConnected}, ` +
        `total ${beforeTotal}→${data.value} ` +
        `(Δ${totalDelta >= 0 ? "+" : ""}${totalDelta}), ` +
        `die=${data.die}, success=${data.success} ` +
        `[prof=${profChanged}, d20=${d20Changed}]`,
    );
}

function makeIcon(kind: "mythic" | "connected"): HTMLElement {
    const icon = document.createElement("i");
    icon.className =
        kind === "mythic"
            ? "fa-solid fa-circle-m mythic-roll-indicator"
            : "fa-solid fa-circle-c connected-roll-indicator";
    icon.dataset.tooltip = kind === "mythic" ? "Mythic Roll" : "Connected Roll";
    icon.setAttribute("inert", "");
    return icon;
}

function injectIcons(message: any, root: HTMLElement): boolean {
    if (!pendingSaveRecords.size) return true;

    const relevantKeys = [...pendingSaveRecords.keys()].filter((k) =>
        k.startsWith(`${message.id}:`),
    );
    if (!relevantKeys.length) return true;

    const rowsContainer = root.querySelector<HTMLElement>(
        ".pf2e-toolbelt-target-targetRows",
    );
    if (!rowsContainer) return false;

    const rows = rowsContainer.querySelectorAll<HTMLElement>(".target-row");
    if (!rows.length) return false;

    let anyInjected = false;

    for (const key of relevantKeys) {
        const record = pendingSaveRecords.get(key);
        if (!record) continue;

        const targetId = key.split(":")[1];
        let row: HTMLElement | null =
            rowsContainer.querySelector<HTMLElement>(
                `[data-target-id="${targetId}"], [data-target-uuid*="${targetId}"]`,
            ) ?? null;

        if (!row) {
            for (const r of rows) {
                const nameEl = r.querySelector(".name");
                if (nameEl?.textContent?.trim() === record.targetName) {
                    row = r;
                    break;
                }
            }
        }

        if (!row) continue;

        const saveIcon = row.querySelector<HTMLElement>(".controls .save");
        if (!saveIcon) continue;

        row.querySelectorAll(
            ".mythic-roll-indicator, .connected-roll-indicator",
        ).forEach((el) => el.remove());

        // Toolbelt already draws its own M inside `.controls` for mythic rerolls.
        const toolbeltAlreadyDrewM = !!row.querySelector(".controls i.reroll");

        if (record.mythic && !toolbeltAlreadyDrewM) saveIcon.before(makeIcon("mythic"));
        if (record.connected) saveIcon.before(makeIcon("connected"));

        anyInjected = true;
    }

    return anyInjected;
}

function tryInjectAfterRender(
    message: any,
    root: HTMLElement,
    attempts = 5,
): void {
    if (attempts <= 0) return;
    try {
        if (injectIcons(message, root)) return;
    } catch (err) {
        console.warn(`${MODULE_ID} | Toolbelt icon injection failed`, err);
        return;
    }
    setTimeout(() => tryInjectAfterRender(message, root, attempts - 1), 50);
}

Hooks.once("ready", () => {
    if (!game.modules.get("pf2e-toolbelt")?.active) {
        logToolbelt(`${MODULE_ID} | PF2e Toolbelt inactive — save integration disabled.`);
        return;
    }

    Hooks.on("pf2e-toolbelt.rollSave", (payload: ToolbeltRollSavePayload) => {
        try {
            processToolbeltSave(payload);
        } catch (err) {
            console.warn(`${MODULE_ID} | Toolbelt save processing failed`, err);
        }
    });

    // Single handler for both connected rerolls (keep tracking → re-inject on
    // re-render) and everything else (drop the record + clean up DOM).
    Hooks.on("pf2e-toolbelt.rerollSave", (payload: any) => {
        const messageId = payload?.message?.id;
        const targetId = payload?.target?.id;
        if (!messageId || !targetId) return;

        const key = recordKey(messageId, targetId);
        const isConnected = payload?.keptRoll?.options?.mythicConnectedReroll === true;

        if (isConnected) {
            pendingSaveRecords.set(key, {
                mythic: true,
                connected: true,
                targetName: payload.target.name,
            });
            logToolbelt(
                `${MODULE_ID} | Toolbelt connected reroll (${payload.target.name}): ` +
                `tracking icons for re-render`,
            );
            return;
        }

        // Hero / plain mythic / keep-higher / keep-lower: drop our indicators.
        if (!pendingSaveRecords.delete(key)) return;
        document
            .querySelectorAll<HTMLElement>(`[data-message-id="${messageId}"]`)
            .forEach((li) =>
                li.querySelectorAll(
                    ".mythic-roll-indicator, .connected-roll-indicator",
                ).forEach((el) => el.remove()),
            );
    });

    Hooks.on("renderChatMessageHTML", (message: any, html: any) => {
        const root = html instanceof HTMLElement ? html : html?.[0];
        if (!root) return;
        setTimeout(() => tryInjectAfterRender(message, root), 100);
    });

    Hooks.on("deleteChatMessage", (message: any) => {
        for (const key of [...pendingSaveRecords.keys()]) {
            if (key.startsWith(`${message.id}:`)) pendingSaveRecords.delete(key);
        }
    });

    logToolbelt(`${MODULE_ID} | Toolbelt save integration registered.`);
});