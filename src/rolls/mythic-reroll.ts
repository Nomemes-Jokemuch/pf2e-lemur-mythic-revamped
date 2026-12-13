import { MIN_D20, MODULE_ID, RESOURCE_SLUG } from "../constants";
import { consumeForceConnected, consumePendingConnectedReroll } from "../state";
import { raiseD20ToMin } from "../utils";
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
            if (!shouldProcess) return;

            const isConnected =
                consumeForceConnected() || consumePendingConnectedReroll();

            // Not our connected reroll: PF2e renders the native M indicator itself.
            if (!isConnected) return;

            const { found, delta } = raiseD20ToMin(newRoll);
            if (!found) {
                console.warn(
                    `${MODULE_ID} | Mythic reroll: d20 not found in roll`,
                    newRoll,
                );
                return;
            }

            if (delta > 0) {
                logMinD20(
                    `${MODULE_ID} | Mythic connected reroll: d20 raised to ${MIN_D20} (+${delta} to total).`,
                    newRoll,
                );
            } else {
                logMinD20(
                    `${MODULE_ID} | Mythic connected reroll: min-d20 already satisfied.`,
                    newRoll,
                );
            }

            newRoll.options.mythicConnectedReroll = true;
        },
    );
});