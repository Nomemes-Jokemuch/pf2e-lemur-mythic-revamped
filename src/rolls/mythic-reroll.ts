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
            // 1. Always clear inherited reroll flag (clone / deepClone propagates it).
            delete newRoll.options.mythicConnectedReroll;

            // 2. Always strip inherited Connected bonus from the cloned options.
            //    `applyConnectedBonus` baked +10 into totalModifier on the previous
            //    roll; PF2e clones that into the new roll's base. Without stripping,
            //    each reroll stacks +10 on top of the last one.
            //
            //    Runs for ANY reroll (hero / plain / mythic / connected), because a
            //    connected roll can be rerolled by any of these. The connected
            //    re-application below only fires for the connected path.
            const prevBonus =
                typeof newRoll.options?.connectedBonusApplied === "number"
                    ? newRoll.options.connectedBonusApplied
                    : 0;
            if (prevBonus > 0) {
                if (typeof newRoll._total === "number") {
                    newRoll._total -= prevBonus;
                }
                if (typeof newRoll._formula === "string") {
                    newRoll._formula = bumpFormula(newRoll._formula, -prevBonus);
                }
                if (typeof newRoll.options?.totalModifier === "number") {
                    newRoll.options.totalModifier -= prevBonus;
                }
                delete newRoll.options.connectedBonusApplied;
            }

            // 3. Only process for our own mythic-point reroll (keep: "new").
            const shouldProcess =
                resource != null &&
                typeof resource === "object" &&
                "slug" in resource &&
                resource.slug === RESOURCE_SLUG &&
                options?.keep === "new";
            if (!shouldProcess) return;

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