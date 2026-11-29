import { CharacterPF2e } from "foundry-helpers";
import { rootOf } from "../utils";
import { collectMythicIconRules } from "../rules/collector";
import { iterMythicSheetTargets } from "../rules/sheet-targets";
import { setPendingRollForActor } from "../state";

function applyMythicMiniIcon(
    container: HTMLElement,
    kind: "mythic" | "connected",
    actor: CharacterPF2e,
): void {
    if (container.querySelector(".mythic-icon-mini")) return;

    const d20 = container.matches(
        'a[data-action="roll-check"], a[data-action="roll-initiative"]',
    )
        ? container
        : container.querySelector<HTMLElement>(
              'a.d20[data-action="roll-check"], ' +
                  'a.roll-icon[data-action="roll-check"], ' +
                  'a.roll-icon[data-action="roll-initiative"], ' +
                  'a.skill-data.rollable[data-action="roll-check"]',
          );
    if (!d20) return;
    if (d20.dataset.mythicSwapped === "true") return;

    const d20svg = d20.querySelector(".d20-svg") ?? d20;
    const rect = d20svg.getBoundingClientRect();
    const baseSize =
        rect.width > 0 && rect.height > 0 ? Math.min(rect.width, rect.height) : 16;

    const inSaves = !!d20.closest("ul.saves");
    const inPerception = !!d20.closest("section.perception");
    const inSpellcasting = !!(
        d20.closest("ol.spellcastingEntry-list") || d20.closest("li.spellcasting-entry")
    );
    const inInitiative = !!d20.closest("section.initiative");

    let iconSize: number;
    if (inSaves) iconSize = Math.max(10, baseSize - 2);
    else if (inPerception || inInitiative) iconSize = baseSize;
    else if (inSpellcasting) iconSize = Math.min(baseSize, 14);
    else iconSize = 19;

    const badge = document.createElement("span");
    badge.className = "mythic-icon-mini";
    badge.setAttribute("role", "button");
    badge.setAttribute("tabindex", "0");
    badge.dataset.tooltip = kind === "connected" ? "Connected Roll" : "Mythic Roll";
    badge.style.fontSize = `${iconSize}px`;
    badge.style.width = `${iconSize}px`;
    badge.style.height = `${iconSize}px`;
    badge.style.margin = "0 2px";
    badge.style.pointerEvents = "auto";
    badge.style.cursor = "pointer";

    if (inSaves) {
        badge.style.marginLeft = "0";
        badge.style.marginRight = "4px";
    } else if (inPerception || inInitiative || inSpellcasting) {
        badge.style.marginLeft = "2px";
        badge.style.marginRight = "4px";
    } else {
        badge.style.marginLeft = "4px";
        badge.style.marginRight = "2px";
    }

    let lastClick = 0;
    badge.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();

        const now = Date.now();
        if (now - lastClick < 300) return;
        lastClick = now;

        setPendingRollForActor(actor.id, kind);
        const me = event as MouseEvent;
        d20.dispatchEvent(
            new MouseEvent("click", {
                bubbles: true,
                cancelable: true,
                view: window,
                shiftKey: me.shiftKey,
                ctrlKey: me.ctrlKey,
                altKey: me.altKey,
                metaKey: me.metaKey,
            }),
        );
    });

    const i = document.createElement("i");
    i.className = `fa-solid ${kind === "connected" ? "fa-circle-c" : "fa-circle-m"}`;
    badge.append(i);

    const skillScore = d20.querySelector(".skill-score");
    if (skillScore) skillScore.insertAdjacentElement("beforebegin", badge);
    else d20.insertAdjacentElement("afterend", badge);
}

Hooks.on("renderActorSheetPF2e", (_app, html) => {
    const app = _app as ActorSheetPF2e<CharacterPF2e>;
    const actor = app.actor;
    if (!actor || actor.type !== "character") return;

    const rules = collectMythicIconRules(actor);
    if (rules.length === 0) return;

    const root = rootOf(html);

    for (const target of iterMythicSheetTargets(root, actor, rules)) {
        applyMythicMiniIcon(target.container, target.kind, actor);
    }
});