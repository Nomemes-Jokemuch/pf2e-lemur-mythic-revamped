import { MODULE_ID } from "../constants";
import { addConnectedTag } from "../utils";
import { setMythicMessageFlags } from "./message-flags";
import { recomputeDegreeOfSuccess } from "./degree-recompute";
import type { CheckMessageLike } from "./types";

// ═══════════════════════════════════════════════════════════════
// Reroll branch
// ═══════════════════════════════════════════════════════════════

export function handleRerollPhase(message: CheckMessageLike): boolean {
    if (!message.isReroll) return false;

    const connectedReroll = message.rolls?.some(
        (r) => (r.options as any)?.mythicConnectedReroll,
    );
    if (!connectedReroll) return true;

    setMythicMessageFlags(message, { connectedReroll: true });

    const dieChanged = message.rolls?.some(
        (r) => (r.options as any)?.connectedDieChanged,
    );
    if (dieChanged) {
        const srcFlavor = (message as any)._source?.flavor;
        if (typeof srcFlavor === "string") {
            const newFlavor = addConnectedTag(srcFlavor);
            if (newFlavor !== srcFlavor) {
                (message as any).updateSource({ flavor: newFlavor });
            }
        }

        try {
            recomputeDegreeOfSuccess(message);
        } catch (err) {
            console.warn(`${MODULE_ID} | recompute reroll DoS failed`, err);
        }
    }
    return true;
}