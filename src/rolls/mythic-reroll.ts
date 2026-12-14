import { MODULE_ID, RESOURCE_SLUG } from "../constants";
import { consumeForceConnected, consumePendingConnectedReroll } from "../state";
import { applyConnectedBonus } from "../utils";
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
            const shouldProcess =
                resource != null &&
                typeof resource === "object" &&
                "slug" in resource &&
                resource.slug === RESOURCE_SLUG &&
                options?.keep === "new";

            // Always clear inherited flag from previous connected rerolls
            // (oldRoll.clone() / deepClone(options) propagates it).
            delete newRoll.options.mythicConnectedReroll;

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