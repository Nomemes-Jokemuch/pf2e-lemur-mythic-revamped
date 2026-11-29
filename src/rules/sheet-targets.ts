import { ActorPF2e } from "foundry-helpers";
import {
    ruleAffectsInitiative,
    ruleAffectsPerception,
    ruleAffectsSave,
    ruleAffectsSkill,
    ruleAffectsSpellcasting,
    type MythicRule,
} from "./matcher";

export type SheetTargetType = "skill" | "save" | "perception" | "initiative" | "spellcasting";

export interface MythicSheetTarget {
    type: SheetTargetType;
    container: HTMLElement;
    rules: MythicRule[];
    /** Statistic/CheckPF2e этого таргета — если есть */
    stat: any | undefined;
    /** true, если хоть одно правило требует connected */
    connected: boolean;
    /** какой FA-иконкой пометить (для mini-icon visual) */
    kind: "mythic" | "connected";
}

function pickKind(rules: MythicRule[]): "mythic" | "connected" {
    return rules.some((r) => r.icon === "connected") ? "connected" : "mythic";
}

export function* iterMythicSheetTargets(
    root: HTMLElement,
    actor: ActorPF2e,
    rules: MythicRule[],
): Generator<MythicSheetTarget> {
    const matching = (pred: (r: MythicRule) => boolean) => rules.filter(pred);

    // ── Skills ──
    const profSection = root.querySelector<HTMLElement>('section[data-tab="proficiencies"]');
    if (profSection) {
        for (const li of profSection.querySelectorAll<HTMLElement>("li[data-statistic]")) {
            const slug = li.dataset.statistic;
            if (!slug) continue;
            const m = matching((r) => ruleAffectsSkill(r, slug, actor));
            if (m.length === 0) continue;
            yield {
                type: "skill",
                container: li,
                rules: m,
                stat: (actor as any).skills?.[slug],
                connected: m.some((r) => r.connected === true),
                kind: pickKind(m),
            };
        }
    }

    // ── Saves ──
    for (const li of root.querySelectorAll<HTMLElement>("ul.saves li[data-save]")) {
        const slug = li.dataset.save;
        if (!slug) continue;
        const m = matching((r) => ruleAffectsSave(r, slug, actor));
        if (m.length === 0) continue;
        yield {
            type: "save",
            container: li,
            rules: m,
            stat: (actor as any).saves?.[slug],
            connected: m.some((r) => r.connected === true),
            kind: pickKind(m),
        };
    }

    // ── Perception ──
    const percRules = matching((r) => ruleAffectsPerception(r, actor));
    if (percRules.length > 0) {
        for (const rd of root.querySelectorAll<HTMLElement>(
            "section.perception .roll-data, .perception .roll-data",
        )) {
            yield {
                type: "perception",
                container: rd,
                rules: percRules,
                stat: (actor as any).perception,
                connected: percRules.some((r) => r.connected === true),
                kind: pickKind(percRules),
            };
        }
    }

    // ── Initiative ──
    const initRules = matching((r) => ruleAffectsInitiative(r, actor));
    if (initRules.length > 0) {
        const initSection = root.querySelector<HTMLElement>("section.roll-data.initiative");
        if (initSection) {
            yield {
                type: "initiative",
                container: initSection,
                rules: initRules,
                stat: (actor as any).initiative,
                connected: initRules.some((r) => r.connected === true),
                kind: pickKind(initRules),
            };
        }
    }

    // ── Spellcasting ──
    const spellRules = matching((r) => ruleAffectsSpellcasting(r, actor));
    if (spellRules.length > 0) {
        for (const entryEl of root.querySelectorAll<HTMLElement>(
            "ol.spellcastingEntry-list > li.spellcasting-entry",
        )) {
            const entryId = entryEl.dataset.itemId;
            const spellcasting = (actor as any).spellcasting;
            const entry = entryId
                ? spellcasting?.get?.(entryId) ?? spellcasting?.contents?.find((e: any) => e.id === entryId)
                : null;

            yield {
                type: "spellcasting",
                container: entryEl,
                rules: spellRules,
                stat: entry?.statistic,
                connected: spellRules.some((r) => r.connected === true),
                kind: pickKind(spellRules),
            };
        }
    }
}