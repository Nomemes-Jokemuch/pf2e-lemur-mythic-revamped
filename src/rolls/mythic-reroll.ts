import { MODULE_ID, RESOURCE_SLUG } from "../constants";
import { consumeForceConnected, consumePendingConnectedReroll } from "../state";
import { applyConnectedBonus, bumpFormula } from "../utils";
import { logMinD20 } from "../logger";
import type { RerollHookOptions, RerollHookResource } from "./chat-cards";

Hooks.once("init", () => {
    Hooks.on(
        "pf2e.reroll" as any,
        (
            _oldRoll: any,
            newRoll: any,
            resource: RerollHookResource,
            options: RerollHookOptions,
        ) => {
            // Always clear inherited reroll flag.
            delete newRoll.options.mythicConnectedReroll;

            // Strip inherited "mythic upgrade" delta that Toolbelt wrongly added.
            // Toolbelt computes totalModifier = old.total - profValue + mythicValue;
            // if old was already mythic-based (per marker), this over-counts by
            // (mythicValue - profValue).
            const toolbeltDelta =
                (newRoll.options.totalModifier ?? 0) -
                (_oldRoll.options.totalModifier ?? 0);
            if (_oldRoll.options?.mythicUpgraded && toolbeltDelta > 0) {
                newRoll._total = (newRoll._total ?? 0) - toolbeltDelta;
                if (typeof newRoll._formula === "string") {
                    newRoll._formula = bumpFormula(newRoll._formula, -toolbeltDelta);
                }
                newRoll.options.totalModifier -= toolbeltDelta;
            }

            // Strip inherited connected bonus.
            const prevBonus =
                typeof newRoll.options?.connectedBonusApplied === "number"
                    ? newRoll.options.connectedBonusApplied
                    : 0;
            if (prevBonus > 0) {
                newRoll._total = (newRoll._total ?? 0) - prevBonus;
                if (typeof newRoll._formula === "string") {
                    newRoll._formula = bumpFormula(newRoll._formula, -prevBonus);
                }
                if (typeof newRoll.options?.totalModifier === "number") {
                    newRoll.options.totalModifier -= prevBonus;
                }
                delete newRoll.options.connectedBonusApplied;
            }

            // Only process for mythic-point rerolls (keep: "new").
            const shouldProcess =
                resource != null &&
                typeof resource === "object" &&
                "slug" in resource &&
                resource.slug === RESOURCE_SLUG &&
                options?.keep === "new";
            if (!shouldProcess) return;

            // Mark this roll as mythic-based for future rerolls' strip logic.
            if (newRoll.options) newRoll.options.mythicUpgraded = true;

            const isConnected =
                consumeForceConnected() || consumePendingConnectedReroll();
            if (!isConnected) return;

            const res = applyConnectedBonus(newRoll);
            if (!res.found) {
                console.warn(
                    `${MODULE_ID} | Connected reroll: d20 not found in roll`,
                    newRoll,
                );
                return;
            }

            if (res.bonusApplied) {
                logMinD20(
                    `${MODULE_ID} | Connected reroll: die=${res.dieValue}, +10 applied`,
                    newRoll,
                );
            } else {
                logMinD20(
                    `${MODULE_ID} | Connected reroll: die=${res.dieValue}, no bonus (11-20)`,
                    newRoll,
                );
            }

            newRoll.options.mythicConnectedReroll = true;
        },
    );
});