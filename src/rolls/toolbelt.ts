import { MODULE_ID } from "../constants";
import { markForceConnected } from "../state";

const DIALOG_WAIT_PATH = "foundry.applications.api.DialogV2.wait";
const TOOLBELT_ID = "pf2e-toolbelt";

// ─────────────────────────────────────────────────────────────
// Toolbelt presence
// ─────────────────────────────────────────────────────────────

function isToolbeltActive(): boolean {
    return !!game.modules.get(TOOLBELT_ID)?.active;
}

// ─────────────────────────────────────────────────────────────
// Structural dialog detection
// ─────────────────────────────────────────────────────────────

interface RerollDialogParts {
    root: HTMLElement;
    mythicLabel: HTMLLabelElement;
    hasConnected: boolean;
}

/**
 * Parse the dialog content and locate the mythic radio option.
 * Returns null if the content is not a Toolbelt reroll dialog.
 */
function parseRerollDialog(content: unknown): RerollDialogParts | null {
    if (typeof content !== "string") return null;

    const root = document.createElement("div");
    root.innerHTML = content;

    const inputs = Array.from(
        root.querySelectorAll<HTMLInputElement>(
            'input[type="radio"][name="reroll"]',
        ),
    );
    if (inputs.length === 0) return null;

    const mythicInput = inputs.find((i) => i.value === "mythic");
    if (!mythicInput) return null;

    const mythicLabel = mythicInput.closest("label");
    if (!mythicLabel) return null;

    const hasConnected = inputs.some((i) => i.value === "connected");

    return { root, mythicLabel, hasConnected };
}

// ─────────────────────────────────────────────────────────────
// Injection
// ─────────────────────────────────────────────────────────────

/**
 * Clone the mythic label, re-target it to "connected", and insert it
 * right after. Returns the new content HTML, or null when injection
 * is not needed / not possible.
 */
function injectConnectedOption(parts: RerollDialogParts): string | null {
    if (parts.hasConnected) return null;

    const connectedLabel = parts.mythicLabel.cloneNode(true) as HTMLLabelElement;

    const connectedInput = connectedLabel.querySelector<HTMLInputElement>(
        'input[type="radio"][name="reroll"]',
    );
    if (!connectedInput) return null;

    connectedInput.value = "connected";
    connectedInput.checked = false;

    // Swap the icon: M → C
    const icon = connectedLabel.querySelector("i");
    if (icon) {
        icon.className = "fa-solid fa-circle-c";
    }

    // Replace the trailing text node (the visible label).
    // Toolbelt renders: <i class="..."></i> Reroll using a Mythic Point
    const textNode = Array.from(connectedLabel.childNodes)
        .reverse()
        .find(
            (n): n is Text =>
                n.nodeType === Node.TEXT_NODE &&
                (n.textContent ?? "").trim() !== "",
        );
    if (textNode) {
        textNode.textContent = " Reroll as Connected";
    }

    parts.mythicLabel.after(connectedLabel);
    return parts.root.innerHTML;
}

// ─────────────────────────────────────────────────────────────
// libWrapper registration
// ─────────────────────────────────────────────────────────────

Hooks.once("setup", () => {
    if (!isToolbeltActive()) {
        console.log(
            `${MODULE_ID} | PF2e Toolbelt inactive — Connected reroll integration disabled.`,
        );
        return;
    }

    const libWrapper = (globalThis as any).libWrapper;
    if (!libWrapper) {
        console.warn(
            `${MODULE_ID} | libWrapper missing — Toolbelt integration disabled.`,
        );
        return;
    }

    try {
        libWrapper.register(
            MODULE_ID,
            DIALOG_WAIT_PATH,
            function (this: any, wrapped: any, ...args: any[]) {
                const config = args[0];
                if (!config || !("content" in config)) {
                    return wrapped.apply(this, args);
                }

                let parts: RerollDialogParts | null = null;
                try {
                    parts = parseRerollDialog(config.content);
                } catch (err) {
                    console.warn(
                        `${MODULE_ID} | Failed to parse Toolbelt reroll dialog:`,
                        err,
                    );
                }
                if (!parts) return wrapped.apply(this, args);

                const newContent = injectConnectedOption(parts);
                if (newContent !== null) {
                    config.content = newContent;
                }

                const promise = wrapped.apply(this, args);
                if (!promise?.then) return promise;

                return promise.then((result: any) => {
                    if (result?.reroll === "connected") {
                        markForceConnected();
                        // Re-route to "mythic" so Toolbelt runs its normal reroll
                        // path (resource spend + `pf2e.reroll` hook). Our hook
                        // handler in `mythic-reroll.ts` sees the force-connected
                        // flag and raises the d20 to 11.
                        return { ...result, reroll: "mythic" };
                    }
                    return result;
                });
            },
            "WRAPPER",
        );
        console.log(`${MODULE_ID} | Toolbelt reroll integration registered.`);
    } catch (err) {
        console.error(`${MODULE_ID} | Failed to wrap DialogV2.wait:`, err);
    }
});