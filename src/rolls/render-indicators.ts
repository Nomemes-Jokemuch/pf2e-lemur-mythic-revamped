import { OPT_CONNECTED_ROLL, OPT_MYTHIC_ROLL } from "../constants";
import { extractAllRollOptions, rootOf } from "../utils";
import { getMythicMessageFlags } from "./message-flags";

function makeRollIcon(kind: "mythic" | "connected"): HTMLElement {
    const i = document.createElement("i");
    if (kind === "mythic") {
        i.className = "fa-solid fa-circle-m reroll-indicator mythic-indicator";
        i.dataset.tooltip = "Mythic Roll";
    } else {
        i.className = "fa-solid fa-circle-c reroll-indicator connected-indicator";
        i.dataset.tooltip = "Connected Roll";
    }
    i.setAttribute("inert", "");
    return i;
}

// ═══════════════════════════════════════════════════════════════
// renderChatMessageHTML — M / C icons
// ═══════════════════════════════════════════════════════════════

Hooks.on("renderChatMessageHTML", (message, html) => {
    const m = message as ChatMessagePF2e;
    const root: HTMLElement = rootOf(html);
    const flags = getMythicMessageFlags(m);

    if (flags.connectedReroll) {
        const mIcon = root.querySelector<HTMLElement>(".reroll-indicator.fa-circle-m");
        const already = mIcon?.previousElementSibling?.classList?.contains(
            "connected-indicator",
        );
        if (mIcon && !already) {
            const cIcon = document.createElement("i");
            cIcon.className = mIcon.className.replace("fa-circle-m", "fa-circle-c");
            cIcon.classList.add("connected-indicator");
            cIcon.dataset.tooltip = "Rerolled as Connected";
            cIcon.setAttribute("inert", "");
            mIcon.before(cIcon);
        }
    }

    const options = extractAllRollOptions(m);
    const isConnected = !!flags.connectedRoll || options.has(OPT_CONNECTED_ROLL);
    const isMythic =
        !!flags.mythicRoll || options.has(OPT_MYTHIC_ROLL) || isConnected;

    if (!isMythic && !isConnected) return;
    if ((m as any).isReroll) return;
    if ((m as any).isDamageRoll || (m as any).isHealingRoll) return;

    const flavorText = root.querySelector<HTMLElement>(".flavor-text");
    if (!flavorText) return;
    if (flavorText.querySelector(".reroll-indicator")) return;

    if (isMythic && !flavorText.querySelector(".mythic-indicator")) {
        flavorText.prepend(makeRollIcon("mythic"));
    }
    if (isConnected && !flavorText.querySelector(".connected-indicator")) {
        flavorText.prepend(makeRollIcon("connected"));
    }
});