import { MODULE_ID } from "../constants";
import { CharacterPF2e } from "foundry-helpers";
import { DEVOUT_DAILY_FEATS } from "./dailies-feats";

const devoutsAwakenedAbility = {
    key: "devouts-awakened-ability",
    condition: (actor: CharacterPF2e) =>
        actor.level >= 5 &&
        actor.itemTypes.feat.some((f) => f.slug === "mr-devouts-awakened-ability"),
    label: "Devout's Awakened Ability",
    rows: (actor: CharacterPF2e) => {
        const actorLevel = actor.level;
        const availableFeats = DEVOUT_DAILY_FEATS.filter(
            (feat) =>
                actorLevel >= feat.minLevel &&
                !actor.items.some((item) => item.uuid === feat.uuid),
        );

        if (availableFeats.length === 0) return [];

        return [
            {
                type: "select",
                slug: "selectedFeat",
                label: "Select an activity",
                options: availableFeats.map((feat) => ({
                    value: feat.uuid,
                    label: feat.name,
                })),
            },
        ];
    },
    process: async ({ rows, addFeat, messages }) => {
        const selectedUuid = rows.selectedFeat;
        if (selectedUuid) {
            const feat = await fromUuid(selectedUuid);
            if (feat) {
                addFeat(feat.toObject(), undefined, true);
                messages.add("feats", { uuid: feat.uuid, label: feat.name });
            }
        }
    },
};

Hooks.once("ready", () => {
    if (game.dailies?.api?.registerCustomDailies) {
        game.dailies.api.registerCustomDailies([devoutsAwakenedAbility]);
    } else {
        console.error(
            `${MODULE_ID} | PF2e Dailies API not found. Custom daily not registered.`,
        );
    }
});