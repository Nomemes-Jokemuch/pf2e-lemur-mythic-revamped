import { MODULE_ID } from "../constants";
import { logToolbelt } from "../logger";
import { evaluateMythicContext } from "../rules/collector";
import { consumePendingRollForActor } from "../state";
import { bumpFormula, getMythicProficiencyLabel, getMythicProficiencyValue } from "../utils";
import {
    computeDegree,
    DOS_KEYS,
} from "../rules/degree";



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
    const beforeTotal = data.value;

    const d20 = roll.dice?.find((d: any) => d.faces === 20);
    const active = d20?.results?.find((r: any) => r.active && !r.discarded);

    // ── Connected: die face 1-10 → +10 ──
    if (isConnected && active) {
        const originalDie = active.result;
        if (originalDie >= 1 && originalDie <= 10) {
            active.result = originalDie + 10;
            totalDelta += 10;
            bonusApplied = true;
        }
    }

    const mythicValue = getMythicProficiencyValue(targetActor);
    const profIdx = data.modifiers.findIndex((m: any) => m.slug === "proficiency");
    const profMod = profIdx >= 0 ? data.modifiers[profIdx] : null;

    if (isMythic && profMod && profMod.modifier !== mythicValue) {
        const profDelta = mythicValue - profMod.modifier;
        totalDelta += profDelta;
        profMod.modifier = mythicValue;
        profMod.label = getMythicProficiencyLabel();
        profChanged = true;

        if (roll.options && typeof roll.options.totalModifier === "number") {
            roll.options.totalModifier += profDelta;
        }
        if (typeof roll._formula === "string") {
            roll._formula = bumpFormula(roll._formula, profDelta);
        }
    }

    if (totalDelta !== 0) {
        roll._total = (roll._total ?? 0) + totalDelta;
        data.value = roll._total;
    }

    if (active) data.die = active.result;

    if (roll.options) {
        if (isMythic && profMod && profMod.modifier === mythicValue) {
            roll.options.mythicUpgraded = true;
        }
        if (bonusApplied) {
            roll.options.connectedBonusApplied = 10;
        }
        data.roll = JSON.stringify(roll.toJSON());
    }

    const { value, unadjusted } = computeDegree(
        roll._total ?? data.value,
        data.die,
        dcValue,
        rollMessage?.flags?.pf2e?.context?.dosAdjustments,
    );
    
    data.success = DOS_KEYS[value];
    data.unadjustedOutcome = DOS_KEYS[unadjusted];

    pendingSaveRecords.set(recordKey(message.id, target.id), {
        mythic: isMythic,
        connected: isConnected,
        targetName: target.name,
    });

    logToolbelt(
        `${MODULE_ID} | Toolbelt save (${target.name}): ` +
        `mythic=${isMythic}, connected=${isConnected}, ` +
        `total ${beforeTotal}→${data.value} ` +
        `(Δ${totalDelta >= 0 ? "+" : ""}${totalDelta}), ` +
        `die=${data.die}, success=${data.success} ` +
        `[prof=${profChanged}, bonus=${bonusApplied}]`,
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
            pendingSaveRecords.set(key, {
                mythic: true,
                connected: true,
                targetName: payload.target.name,
            });
            logToolbelt(
                `${MODULE_ID} | Toolbelt connected reroll (${payload.target.name}): ` +
                `die=${data.die}, success=${data.success}`,
            );
            return;
        }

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
