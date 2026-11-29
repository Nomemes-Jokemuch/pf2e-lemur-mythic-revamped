import { MIN_D20, MODULE_ID, RESOURCE_SLUG } from "../constants";
import { consumeForceConnected } from "../state";
import { raiseD20ToMin } from "../utils";
import { logMinD20 } from "../logger";
import type { RerollHookOptions, RerollHookResource } from "./chat-cards";

Hooks.once("init", () => {
    Hooks.on(
        "pf2e.reroll" as any,
        (
        _oldRoll: any,
        newRoll: any,
        third: RerollHookResource,
        fourth: RerollHookOptions,
        ) => {
            const shouldProcess =
                third != null &&
                typeof third === "object" &&
                "slug" in third &&
                third.slug === RESOURCE_SLUG &&
                fourth?.keep === "new";
            if (!shouldProcess) return;

            const isConnected = consumeForceConnected();

            if (!isConnected) {
                newRoll.options.mythicReroll = true;
                return;
            }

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

            newRoll.options.mythicReroll = true;
            newRoll.options.mythicConnectedReroll = true;
        },
    );
});