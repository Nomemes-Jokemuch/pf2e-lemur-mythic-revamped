import { MODULE_ID } from "../constants";
import { hasMythicPoints, rootOf, spendMythicPoint } from "../utils";
import { clearPendingRollForActor, peekPendingRollForActor, setPendingRollForActor } from "../state";
import { logToolbelt } from "../logger";

const TEMPLATE_PATH = `modules/${MODULE_ID}/templates/check-dialog.hbs`;

type TemplateDelegate = (ctx: Record<string, unknown>) => string;

async function getTpl(path: string): Promise<TemplateDelegate> {
    return foundry.applications.handlebars.getTemplate(path) as Promise<TemplateDelegate>;
}

Hooks.once("init", async () => {
    try {
        await getTpl(TEMPLATE_PATH);
    } catch (err) {
        console.error(`${MODULE_ID} | Failed to load check-dialog template:`, err);
    }
});

// ─────────────────────────────────────────────────────────────
// Core: change proficiency in the live CheckModifier
// ─────────────────────────────────────────────────────────────

function applyMythicProficiencyToCheck(
    dialog: any,
    actor: CharacterPF2e | null,
): boolean {
    const check = dialog.check;
    if (!check?.modifiers) return false;

    const prof = check.modifiers.find((m: any) => m?.slug === "proficiency");
    if (!prof) {
        logToolbelt(
            `${MODULE_ID} | No proficiency modifier on check; ` +
            `skipping dialog-side mythic prof swap.`,
        );
        return false;
    }

    if (!actor) {
        logToolbelt(
            `${MODULE_ID} | No actor resolved in check dialog; ` +
            `skipping dialog-side mythic prof swap.`,
        );
        return false;
    }

    const pwol = game.pf2e.settings.variants.pwol.enabled;
    const mythicValue = 10 + (pwol ? 0 : actor.level);

    if (prof.modifier === mythicValue) return true; // idempotent

    prof.modifier = mythicValue;
    prof.label = game.i18n.localize("PF2E.TraitMythic") || "Mythic";

    check.calculateTotal();
    return true;
}

function submitDialogForm(root: HTMLElement): void {
    const form = root.querySelector("form");
    form?.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
}

// ─────────────────────────────────────────────────────────────
// Spend guard
// ─────────────────────────────────────────────────────────────

function guardFormSubmit(
    form: HTMLFormElement | null,
    actor: CharacterPF2e,
    checkbox: HTMLInputElement,
): void {
    if (!form) return;
    let spent = false;

    form.addEventListener(
        "submit",
        async (event) => {
            if (spent) return;
            if (!checkbox.checked) return;
            if (!hasMythicPoints(actor)) {
                event.preventDefault();
                event.stopPropagation();
                ui.notifications.warn(
                    "Not enough Mythic Points to spend. Roll cancelled.",
                );
                return;
            }
            spent = true;
            await spendMythicPoint(actor);
        },
        { capture: true },
    );
}

// ─────────────────────────────────────────────────────────────
// Layout
// ─────────────────────────────────────────────────────────────

function adjustWindowHeight(
    windowEl: HTMLElement | null,
    spendToggle: HTMLElement | null,
    buttonsRow: HTMLElement | null,
): void {
    if (!windowEl) return;
    void windowEl.offsetHeight;

    const toggleH = spendToggle ? Math.ceil(spendToggle.getBoundingClientRect().height) : 0;
    const buttonsH = buttonsRow ? Math.ceil(buttonsRow.getBoundingClientRect().height) : 0;
    const added = toggleH + buttonsH + 16;
    if (added <= 0) return;

    const base = parseFloat(windowEl.dataset.mythicBaseHeight ?? "");
    if (Number.isNaN(base)) return;

    const newHeight = Math.round(base + added);
    windowEl.style.height = `${newHeight}px`;

    const rect = windowEl.getBoundingClientRect();
    if (rect.bottom > window.innerHeight) {
        windowEl.style.top = `${Math.max(0, window.innerHeight - newHeight - 8)}px`;
    }
}

function injectSpendToggle(root: HTMLElement, toggleGroup: HTMLElement): void {
    const rollModePanel = root.querySelector<HTMLElement>(".roll-mode-panel");
    if (!rollModePanel) {
        const form = root.querySelector<HTMLElement>("form");
        if (form) form.prepend(toggleGroup);
        return;
    }
    const groups = rollModePanel.querySelectorAll<HTMLElement>(":scope > .form-group");
    const lastGroup = groups.item(groups.length - 1);
    if (lastGroup) lastGroup.before(toggleGroup);
    else rollModePanel.append(toggleGroup);
}

// ─────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────


const profAppliedForDialogs = new WeakSet<object>();

const closeHookedDialogs = new WeakSet<object>();

Hooks.on("renderCheckModifiersDialog", async (dialog: any, html: any) => {
    const root = rootOf(html);
    if (!root) return;

    const actor: CharacterPF2e | null =
        dialog.context?.actor ??
        dialog.context?.origin?.actor ??
        dialog.context?.token?.actor ??
        game.user.character ??
        null;
    if (!actor) return;

    if (!closeHookedDialogs.has(dialog)) {
        closeHookedDialogs.add(dialog);
        const originalClose = dialog.close;
        dialog.close = async function (options?: { force?: boolean }) {
            if (!this.isResolved) clearPendingRollForActor(actor.id);
            return originalClose.call(this, options);
        };
    }


    const pending = peekPendingRollForActor(actor.id);
    let needsRerender = false;
    if (
        (pending === "mythic" || pending === "connected") &&
        !profAppliedForDialogs.has(dialog)
    ) {
        if (applyMythicProficiencyToCheck(dialog, actor)) {
            profAppliedForDialogs.add(dialog);
            needsRerender = true;
        }
    }


    await injectMythicUI(root, dialog, actor);


    if (needsRerender) {
        dialog.render(true);

        setTimeout(() => {
            const freshRoot = (
                dialog.element instanceof jQuery
                    ? (dialog.element as any)[0]
                    : dialog.element
            ) as HTMLElement | null;
            if (freshRoot && !freshRoot.querySelector(".mythic-connected-buttons")) {
                void injectMythicUI(freshRoot, dialog, actor);
            }
        }, 50);
    }
});

async function injectMythicUI(
    root: HTMLElement,
    dialog: any,
    actor: CharacterPF2e,
): Promise<void> {
    if (root.querySelector(".mythic-connected-buttons")) return;

    const submitButton = root.querySelector<HTMLButtonElement>("button[type=submit]");
    if (!submitButton) return;

    const windowEl: HTMLElement | null =
        root.closest<HTMLElement>(".window-app, .application, .dialog") ??
        ((dialog.element instanceof jQuery
            ? dialog.element[0]
            : dialog.element) as HTMLElement | null);

    if (windowEl && !windowEl.dataset.mythicBaseHeight) {
        void windowEl.offsetHeight;
        windowEl.dataset.mythicBaseHeight = String(
            Math.round(windowEl.getBoundingClientRect().height),
        );
    }

    let htmlString: string;
    try {
        const template = await getTpl(TEMPLATE_PATH);
        htmlString = template({});
    } catch (err) {
        console.error(`${MODULE_ID} | Failed to render check-dialog template:`, err);
        return;
    }


    if (!submitButton.isConnected) return;

    const temp = document.createElement("div");
    temp.innerHTML = htmlString;

    const spendToggle = temp.querySelector<HTMLElement>(".mythic-spend-toggle-group");
    const buttonsRow = temp.querySelector<HTMLElement>(".mythic-connected-buttons");
    if (spendToggle) injectSpendToggle(root, spendToggle);
    if (buttonsRow) submitButton.before(buttonsRow);

    const mythicBtn = root.querySelector<HTMLButtonElement>(".mythic-roll-button");
    const connectedBtn = root.querySelector<HTMLButtonElement>(".connected-roll-button");

    mythicBtn?.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        applyMythicProficiencyToCheck(dialog, actor);
        if (actor) setPendingRollForActor(actor.id, "mythic");
        submitDialogForm(root);
    });

    connectedBtn?.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        applyMythicProficiencyToCheck(dialog, actor);
        if (actor) setPendingRollForActor(actor.id, "connected");
        submitDialogForm(root);
    });

    const spendCheckbox = root.querySelector<HTMLInputElement>(
        'input[name="spend-mythic-point"]',
    );
    if (spendCheckbox) {
        guardFormSubmit(root.querySelector("form"), actor, spendCheckbox);
    }

    adjustWindowHeight(windowEl, spendToggle, buttonsRow);
}