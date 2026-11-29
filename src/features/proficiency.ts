import { MODULE_ID } from "../constants";
import { rootOf } from "../utils";

interface AdjustModifierRule {
    key: "AdjustModifier";
    selectors?: string[];
    mode?: "add" | "multiply" | "override" | "upgrade" | "downgrade";
    value?: string | number;
    slug?: string;
    relabel?: string;
    predicate?: string[];
    identifier?: string;
    [key: string]: unknown;
}

interface RollOptionRule {
    key: "RollOption";
    option?: string;
    [key: string]: unknown;
}

type RuleElement = AdjustModifierRule | RollOptionRule | { [k: string]: unknown };

interface MinimalItemData {
    name?: string;
    type?: string;
    system?: Record<string, any>;
    flags?: Record<string, any>;
    [key: string]: unknown;
}

export function buildMythicProficiencyData(
    data: MinimalItemData,
    selectors: string[] = ["skill-check"],
    extraPredicates: string[] = [],
): MinimalItemData {
    const system = data.system ?? {};
    const rules: RuleElement[] = Array.isArray(system.rules)
        ? (system.rules as RuleElement[])
        : [];

    const updatedSystem: Record<string, any> = { ...system };
    if (data.type === "lore") {
        updatedSystem.proficient = {
            ...(system.proficient ?? {}),
            value: 1,
        };
    } else if (system.proficiency) {
        updatedSystem.proficiency = {
            ...system.proficiency,
            value: 1,
        };
    }

    const filteredRules = rules.filter(
        (r) =>
            !(r?.key === "RollOption" && r?.option === "mr-mythic-roll") &&
            !(r?.key === "AdjustModifier" && r?.relabel === "Mythic"),
    );

    const baseSlug = (data.name ?? "")
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
    const fullSlug =
        data.type === "lore" && !baseSlug.endsWith("-lore")
            ? `${baseSlug}-lore`
            : baseSlug;

    const mythicRule: AdjustModifierRule = {
        key: "AdjustModifier",
        selectors,
        mode: "upgrade",
        value: "10+@actor.level",
        slug: "proficiency",
        relabel: "Mythic",
        predicate: [`skill:${fullSlug}`, ...extraPredicates],
    };

    return {
        ...data,
        system: {
            ...updatedSystem,
            rules: [...filteredRules, mythicRule],
        },
        flags: {
            ...(data.flags ?? {}),
            [MODULE_ID]: {
                ...((data.flags ?? {})[MODULE_ID] ?? {}),
                mythicProficiency: true,
            },
        },
    };
}

export function applyMythicRankVisual(row: Element): void {
    const select = row.querySelector<HTMLSelectElement>(
        "select.pf-rank, " +
        "select.skill-proficiency, " +
        "select[data-item-property='system.proficient.value'], " +
        "select[data-item-property='system.proficiency.value']",
    );
    if (select) {
        applyToSelect(select);
        return;
    }

    const span = row.querySelector<HTMLSpanElement>(
        "span.pf-rank, " +          
        ".pf-rank:not(select)",
    );
    if (span) {
        applyToSpan(span);
    }
}

function applyToSelect(select: HTMLSelectElement): void {
    if (select.classList.contains("mythic-rank")) return;

    const originalValue = select.value;     
    select.classList.add("mythic-rank");
    select.setAttribute("data-tooltip", "Mythic Proficiency");
    select.setAttribute("aria-label", "Mythic");

    select.replaceChildren();
    const opt = document.createElement("option");
    opt.value = originalValue;
    opt.textContent = "MYTHIC";
    opt.selected = true;
    select.append(opt);
}

function applyToSpan(span: HTMLSpanElement): void {
    if (span.classList.contains("mythic-rank")) return;

    span.classList.add("mythic-rank");
    span.setAttribute("data-tooltip", "Mythic Proficiency");
    span.setAttribute("aria-label", "Mythic");
    span.textContent = "MYTHIC";
}

Hooks.on("renderActorSheetPF2e", (_sheet, html) => {
    const sheet = _sheet as ActorSheetPF2e<ActorPF2e>;
    const actor = sheet.actor;
    if (!actor) return;

    const mythicLores = actor.items.filter(
        (item) =>
            item.type === "lore" &&
            item.getFlag(MODULE_ID, "mythicProficiency") === true,
    );
    if (mythicLores.length === 0) return;

    const root: HTMLElement = rootOf(html);

    for (const lore of mythicLores) {
        const row = root.querySelector<HTMLElement>(
            `li[data-item-id="${lore.id}"]`,
        );
        if (!row) continue;

        applyMythicRankVisual(row);

        const d20 = row.querySelector<HTMLElement>("a.d20[data-tooltip]");
        if (d20) {
            const tip = d20.getAttribute("data-tooltip") ?? "";
            d20.setAttribute(
                "data-tooltip",
                tip.replace(
                    /\b(Untrained|Trained|Expert|Master|Legendary)\b/g,
                    "Mythic",
                ),
            );
        }
    }
});

// ─────────────────────────────────────────────────────────────
// Хелперы для нового потока Mythic Lore
// ─────────────────────────────────────────────────────────────

export function slugifyLoreName(name: string): string {
    const base = name
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
    return base.endsWith("-lore") ? base : `${base}-lore`;
}

export function normalizeLoreName(name: string): string {
    const trimmed = name.trim();
    if (/ lore$/i.test(trimmed)) return trimmed;
    return `${trimmed} Lore`;
}

/**
 * Создаёт item-lore БЕЗ AdjustModifier — мифическая профа
 * навешивается кастомным RE на эффект-родитель.
 */
export function buildPlainMythicLoreData(name: string): MinimalItemData {
    const normalized = normalizeLoreName(name);
    return {
        name: normalized,
        type: "lore",
        system: {
            proficient: { value: 1 }, // trained по умолчанию; RE поднимает до MYTHIC
        },
        flags: {
            [MODULE_ID]: { mythicProficiency: true },
        },
    };
}