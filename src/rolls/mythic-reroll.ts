import { MODULE_ID, RESOURCE_SLUG } from "../constants";
import { consumeForceConnected, consumePendingConnectedReroll } from "../state";
import { applyConnectedBonus, bumpFormula } from "../utils";
import { logMinD20 } from "../logger";
import type { RerollHookOptions, RerollHookResource } from "./types";

Hooks.once("init", () => {
    Hooks.on(
        "pf2e.reroll" as any,
        (_oldRoll: any, newRoll: any, resource: RerollHookResource, options: RerollHookOptions) => {
            delete newRoll.options.mythicConnectedReroll;
            delete newRoll.options.connectedDieChanged;
            delete newRoll.options.connectedBonusApplied;
            delete newRoll.options.connectedOriginalDie;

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

            const shouldProcess =
                resource != null &&
                typeof resource === "object" &&
                "slug" in resource &&
                resource.slug === RESOURCE_SLUG &&
                options?.keep === "new";
            if (!shouldProcess) return;

            if (newRoll.options) newRoll.options.mythicUpgraded = true;

            const isConnected =
                consumeForceConnected() || consumePendingConnectedReroll();
            if (!isConnected) return;

            const res = applyConnectedBonus(newRoll);
            if (!res.found) {
                console.warn(`${MODULE_ID} | Connected reroll: d20 not found`, newRoll);
                return;
            }

            if (res.bonusApplied) {
                logMinD20(
                    `${MODULE_ID} | Connected reroll: die ${res.originalDieValue}→${res.dieValue}, +10 to total`,
                    newRoll,
                );
            } else {
                logMinD20(
                    `${MODULE_ID} | Connected reroll: die=${res.dieValue}, no change (11-20)`,
                    newRoll,
                );
            }

            newRoll.options.mythicConnectedReroll = true;
        },
    );
});