import { MODULE_ID } from "../constants";
import { logToolbelt } from "../logger";
import { evaluateMythicContext } from "../rules/collector";
import { consumePendingRollForActor } from "../state";
import { bumpFormula } from "../utils";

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
    ignoreNat1 = false,
): { value: number; unadjusted: number } {
    let base: number;
    if (rollTotal - dcValue >= 10) base = 3;
    else if (dcValue - rollTotal >= 10) base = 0;
    else if (rollTotal >= dcValue) base = 2;
    else base = 1;

    let unadjusted: number;
    if (dieResult === 20) {
        unadjusted = Math.min(base + 1, 3);
    } else if (dieResult === 1 && !ignoreNat1) {
        unadjusted = Math.max(base - 1, 0);
    } else {
        unadjusted = base;
    }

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
    let bonusApplied = false;
    let isNat1 = false;
    const beforeTotal = data.value;

    const d20 = roll.dice?.find((d: any) => d.faces === 20);
    const active = d20?.results?.find((r: any) => r.active && !r.discarded);
    if (active) data.die = active.result;

    if (isConnected && active) {
        isNat1 = active.result === 1;
        if (active.result >= 1 && active.result <= 10) {
            totalDelta += 10;
            bonusApplied = true;
            data.modifiers.push({
                excluded: false,
                label: "Connected",
                modifier: 10,
                slug: "connected",
            });
        }
    }

    const pwol = game.pf2e.settings.variants.pwol.enabled;
    const mythicValue = 10 + (pwol ? 0 : targetActor.level);
    const profIdx = data.modifiers.findIndex(
        (m: any) => m.slug === "proficiency",
    );
    const profMod = profIdx >= 0 ? data.modifiers[profIdx] : null;

    if (isMythic && profMod && profMod.modifier !== mythicValue) {
        const profDelta = mythicValue - profMod.modifier;
        totalDelta += profDelta;
        profMod.modifier = mythicValue;
        profMod.label = game.i18n.localize("PF2E.TraitMythic") || "Mythic";
        profChanged = true;
    }

    pendingSaveRecords.set(recordKey(message.id, target.id), {
        mythic: isMythic,
        connected: isConnected,
        targetName: target.name,
    });

    // Apply numeric changes if any.
    if (totalDelta !== 0) {
        roll._total = (roll._total ?? 0) + totalDelta;
        try {
            if (typeof roll._formula === "string") {
                roll._formula = bumpFormula(roll._formula, totalDelta);
            }
        } catch (err) {
            console.warn(`${MODULE_ID} | Toolbelt save: formula bump failed`, err);
        }
        if (roll.options && typeof roll.options.totalModifier === "number") {
            roll.options.totalModifier += totalDelta;
        }
        data.value = roll._total;
    }

    // ALWAYS set markers (needed by reroll-time strip logic) + re-serialize.
    // Even when totalDelta === 0: the initial save may already be mythic
    // (via our RE applied to the check), and Toolbelt's rerollSave then
    // over-counts by (mythicValue - profValue) unless the strip fires.
    if (roll.options) {
        if (profMod && profMod.modifier === mythicValue) {
            roll.options.mythicUpgraded = true;
        }
        if (bonusApplied) {
            roll.options.connectedBonusApplied = 10;
        }
        data.roll = JSON.stringify(roll.toJSON());
    }

    if (totalDelta === 0 && !isNat1) {
        logToolbelt(
            `${MODULE_ID} | Toolbelt save (${target.name}): ` +
            `mythic=${isMythic}, connected=${isConnected}, ` +
            `no numeric change (markers set)`,
        );
        return;
    }

    const { value, unadjusted } = computeDegree(
        roll._total ?? data.value,
        data.die,
        dcValue,
        rollMessage?.flags?.pf2e?.context?.dosAdjustments,
        isNat1,
    );
    data.success = DOS_KEYS[value];
    data.unadjustedOutcome = DOS_KEYS[unadjusted];

    logToolbelt(
        `${MODULE_ID} | Toolbelt save (${target.name}): ` +
        `mythic=${isMythic}, connected=${isConnected}, ` +
        `total ${beforeTotal}→${data.value} ` +
        `(Δ${totalDelta >= 0 ? "+" : ""}${totalDelta}), ` +
        `die=${data.die}, success=${data.success} ` +
        `[prof=${profChanged}, bonus=${bonusApplied}, nat1=${isNat1}]`,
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

    Hooks.on("pf2e-toolbelt.rerollSave", (payload: any) => {
        const messageId = payload?.message?.id;
        const targetId = payload?.target?.id;
        if (!messageId || !targetId) return;

        const key = recordKey(messageId, targetId);
        const data = payload?.data;
        const isConnected = payload?.keptRoll?.options?.mythicConnectedReroll === true;

    if (isConnected && data) {
        const dieValue = data.die;
        const appliedBonus = dieValue >= 1 && dieValue <= 10;
        const isNat1 = dieValue === 1;

        // ALWAYS exclude any previous "Connected" modifiers — they belong to the
        // discarded roll. Prevents duplicate "Connected +10" in the tooltip.
        for (const mod of data.modifiers) {
            if (mod.slug === "connected") {
                mod.excluded = true;
            }
        }

        if (appliedBonus) {
            data.modifiers.push({
                excluded: false,
                label: "Connected",
                modifier: 10,
                slug: "connected",
            });
        }

        if (isNat1) {
            const dcValue = payload?.rollMessageData?.context?.dc?.value;
            if (typeof dcValue === "number") {
                const { value, unadjusted } = computeDegree(
                    data.value,
                    dieValue,
                    dcValue,
                    data.dosAdjustments,
                    true, // ignoreNat1
                );
                data.success = DOS_KEYS[value];
                data.unadjustedOutcome = DOS_KEYS[unadjusted];
            }
        }

        logToolbelt(
            `${MODULE_ID} | Toolbelt connected reroll (${payload.target.name}): ` +
            `die=${dieValue}, bonus=${appliedBonus}, nat1=${isNat1} → ` +
            `success=${data.success}`,
        );

        pendingSaveRecords.set(key, {
            mythic: true,
            connected: true,
            targetName: payload.target.name,
        });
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
