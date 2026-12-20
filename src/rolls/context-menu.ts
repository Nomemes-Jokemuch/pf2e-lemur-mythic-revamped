import { MODULE_ID, RESOURCE_SLUG } from "../constants";
import { hasMythicPoints } from "../utils";
import { clearForceConnected, markForceConnected } from "../state";

// ═══════════════════════════════════════════════════════════════
// Context menu: "Reroll as Connected"
// ═══════════════════════════════════════════════════════════════

Hooks.on("getChatMessageContextOptions", (_chatLog, options) => {
    const mythicIndex = options.findIndex((opt: any) => {
        if (opt.icon?.includes("fa-circle-m")) return true;
        const label = opt.label ?? "";
        return (
            label === game.i18n.localize("PF2E.RerollMenu.MythicPoint") ||
            label === "Reroll using a Mythic Point"
        );
    });
    if (mythicIndex === -1) return;

    options.splice(mythicIndex + 1, 0, {
        label: "Reroll as Connected",
        icon: "fa-solid fa-circle-c",
        visible: (li: HTMLElement) => {
            const message = game.messages.get(li.dataset.messageId ?? "");
            if (!message) return false;
            if (!(message as any).isCheckRoll) return false;
            if ((message as any).isReroll) return false;
            return true;
        },
        onClick: async (_event: Event, li: HTMLElement) => {
            const message = game.messages.get(li.dataset.messageId ?? "");
            if (!message || !(message as any).isCheckRoll || (message as any).isReroll) {
                return;
            }

            const actor = (message as any).speakerActor as CharacterPF2e | null;
            if (!actor) {
                ui.notifications.error(
                    "Reroll as Connected: could not determine the actor.",
                );
                return;
            }
            if (!hasMythicPoints(actor)) {
                ui.notifications.warn(
                    "Reroll as Connected: not enough Mythic Points. Reroll cancelled.",
                );
                return;
            }

            markForceConnected();
            try {
                await game.pf2e.Check.rerollFromMessage(message, {
                    resource: RESOURCE_SLUG,
                    keep: "new",
                } as any);
            } catch (err) {
                console.error(`${MODULE_ID} | Mythic reroll failed:`, err);
                ui.notifications.error(
                    "Reroll as Connected failed. See console for details.",
                );
            } finally {
                clearForceConnected();
            }
        },
    } as any);
});