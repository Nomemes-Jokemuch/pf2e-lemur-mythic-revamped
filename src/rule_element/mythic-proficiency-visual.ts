import { ActorPF2e, CharacterPF2e } from "foundry-helpers";
import { applyMythicRankVisual } from "../features/proficiency";
import { rootOf } from "../utils";
import { collectMythicProficiencyRules } from "../rules/collector";
import { iterMythicSheetTargets } from "../rules/sheet-targets";
import { ruleAffectsAttack, ruleAffectsAttackForCategory, ruleAffectsClassDC, type MythicRule } from "../rules/matcher";

// ─────────────────────────────────────────────────────────────
// d20 → M/C icon
// ─────────────────────────────────────────────────────────────

function applyMythicDiceIcon(container: HTMLElement, connected: boolean): void {
    const d20 = container.matches('a[data-action="roll-check"]')
        ? container
        : container.querySelector<HTMLElement>(
              'a.d20[data-action="roll-check"], ' +
                  'a.roll-icon[data-action="roll-check"], ' +
                  'a.roll-icon[data-action="roll-initiative"], ' +
                  'a.skill-data.rollable[data-action="roll-check"]',
          );
    if (!d20) return;
    if (d20.dataset.mythicSwapped === "true") return;

    const svgContainer = d20.querySelector<HTMLElement>(".d20-svg");
    const d20svg = svgContainer ?? d20;
    const rect = d20svg.getBoundingClientRect();
    const size =
        rect.width > 0 && rect.height > 0 ? Math.min(rect.width, rect.height) : 20;

    const isSavesPerception = !!(
        container.closest("ul.saves") ||
        container.closest("section.perception") ||
        container.closest("section.initiative") ||
        container.closest(".initiative")
    );
    const isSpellcasting = !!(
        container.closest("ol.spellcastingEntry-list") || container.closest(".spellcasting-entry")
    );

    let icon: HTMLElement;

    if (isSavesPerception) {
        const badge = document.createElement("span");
        badge.className = "mythic-dice-badge";
        badge.dataset.letter = connected ? "C" : "M";
        badge.dataset.tooltip = connected ? "Mythic Roll (Connected)" : "Mythic Roll";
        badge.style.setProperty("--mythic-badge-size", `${size}px`);
        icon = badge;
    } else {
        const effectiveSize = isSpellcasting ? Math.min(size, 14) : Math.min(size, 19);
        const i = document.createElement("i");
        i.className = `fa-solid ${connected ? "fa-circle-c" : "fa-circle-m"}`;
        i.dataset.tooltip = connected ? "Mythic Roll (Connected)" : "Mythic Roll";
        i.style.fontSize = `${effectiveSize}px`;
        i.style.lineHeight = "1";
        i.style.display = "inline-flex";
        icon = i;
    }

    if (svgContainer) svgContainer.replaceChildren(icon);
    else d20.replaceChildren(icon);

    d20.dataset.mythicSwapped = "true";
    d20.classList.add("mythic-swap-active");
}

// ─────────────────────────────────────────────────────────────
// Strikes
// ─────────────────────────────────────────────────────────────

function strikeIsMythic(strikeEl: HTMLElement, rules: MythicRule[], actor: ActorPF2e): boolean {
    const group = strikeEl.closest<HTMLElement>(".button-group") ?? strikeEl;
    const container = group.closest<HTMLElement>("[data-item-id]");
    const itemId = container?.dataset.itemId;
    const item = itemId ? actor.items.get(itemId) : null;
    const category = (item as any)?.system?.category as string | undefined;

    return rules.some((r) => ruleAffectsAttackForCategory(r, category, actor));
}

function renderStrikes(root: HTMLElement, actor: ActorPF2e, rules: MythicRule[]): void {
    if (!rules.some((r) => ruleAffectsAttack(r, actor))) return;
    for (const btn of root.querySelectorAll<HTMLButtonElement>("button.variant-strike")) {
        if (strikeIsMythic(btn, rules, actor)) btn.classList.add("mythic-strike");
    }
}

// ─────────────────────────────────────────────────────────────
// Class DC
// ─────────────────────────────────────────────────────────────

function renderClassDC(root: HTMLElement, actor: ActorPF2e, rules: MythicRule[]): void {
    if (!rules.some((r) => ruleAffectsClassDC(r, actor))) return;

    const section = root.querySelector<HTMLElement>('section[data-tab="proficiencies"]');
    if (!section) return;

    for (const header of section.querySelectorAll<HTMLElement>(":scope > header")) {
        if (!header.textContent?.includes("Class DC")) continue;
        const ul = header.nextElementSibling;
        if (ul?.tagName !== "UL") continue;
        for (const li of ul.querySelectorAll<HTMLElement>("li")) {
            applyMythicRankVisual(li);
        }
    }
}

// ─────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────

Hooks.on("renderActorSheetPF2e", (_app, html) => {
    const app = _app as ActorSheetPF2e<CharacterPF2e>;
    const actor = app.actor;
    if (!actor || actor.type !== "character") return;

    const rules = collectMythicProficiencyRules(actor);
    if (rules.length === 0) return;

    const root = rootOf(html);

    for (const target of iterMythicSheetTargets(root, actor, rules)) {
        applyMythicDiceIcon(target.container, target.connected);

        if (target.type === "spellcasting") {
            for (const el of target.container.querySelectorAll<HTMLElement>(".spellcasting-prof.button-group")) {
                if (!el.querySelector(".mythic-rank")) applyMythicRankVisual(el);
            }
        } else if (target.type !== "initiative") {
            applyMythicRankVisual(target.container);
        }
    }

    renderStrikes(root, actor, rules);
    renderClassDC(root, actor, rules);
});