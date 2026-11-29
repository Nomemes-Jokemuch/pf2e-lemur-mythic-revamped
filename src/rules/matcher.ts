import { ActorPF2e, ItemPF2e } from "foundry-helpers";

export interface MythicRule {
    key: string;
    selector?: string;
    selectors?: string[];
    predicate?: unknown;
    connected?: boolean;
    icon?: "mythic" | "connected";
    /** Item-носитель правила. Нужен для resolve `{item|...}` в selector. */
    item?: ItemPF2e;
}

// ─────────────────────────────────────────────────────────────
// Селекторы: `selector` vs `selectors` + resolve `{item|...}`
// ─────────────────────────────────────────────────────────────

const INJECT_REGEX = /^\{(\w+)\|(.+)\}$/;

function resolveSelectorString(sel: string, item: ItemPF2e | undefined): string {
    if (!item || typeof sel !== "string") return sel;
    const match = INJECT_REGEX.exec(sel);
    if (!match) return sel;

    const [, scope, path] = match;
    try {
        if (scope === "item") {
            const v = foundry.utils.getProperty(item, path);
            return v != null ? String(v) : sel;
        }
        if (scope === "actor") {
            const actor = item.actor;
            if (!actor) return sel;
            const v = foundry.utils.getProperty(actor, path);
            return v != null ? String(v) : sel;
        }
    } catch {
        /* getProperty может бросить на кривом path — молча возвращаем sel */
    }
    return sel;
}

/** Возвращает resolved-селекторы с учётом `selector` vs `selectors` и `{item|...}`. */
function effectiveSelectors(rule: MythicRule): string[] {
    const base = rule.selector ? [rule.selector] : (rule.selectors ?? []);
    return base.map((s) => resolveSelectorString(String(s), rule.item));
}

// ─────────────────────────────────────────────────────────────
// Predicate: cache + test
// ─────────────────────────────────────────────────────────────

const predicateCache = new Map<string, any>();
const PREDICATE_CACHE_MAX = 50;

function getPredicate(rule: MythicRule): any | null {
    if (!rule.predicate) return null;

    const PredicateCls = (game.pf2e as any)?.Predicate;
    if (typeof PredicateCls !== "function") return null;

    let key: string;
    try {
        key = JSON.stringify(rule.predicate);
    } catch {
        return null;
    }

    let cached = predicateCache.get(key);
    if (cached) return cached;

    try {
        // ← вот это единственное содержательное изменение:
        //    передаём исходную (вложенную) структуру, не результат flatten.
        cached = new PredicateCls(rule.predicate as any);
    } catch {
        return null;
    }

    if (predicateCache.size >= PREDICATE_CACHE_MAX) {
        const firstKey = predicateCache.keys().next().value;
        if (firstKey !== undefined) predicateCache.delete(firstKey);
    }
    predicateCache.set(key, cached);
    return cached;
}

function testPredicate(
    rule: MythicRule,
    actor: ActorPF2e,
    contextOptions: string[],
): boolean {
    const predicate = getPredicate(rule);
    if (!predicate) return true;

    let baseOptions: string[];
    try {
        baseOptions = actor.getRollOptions() as string[];
    } catch {
        baseOptions = [];
    }

    try {
        return predicate.test(new Set([...baseOptions, ...contextOptions]));
    } catch {
        return false;
    }
}

// ─────────────────────────────────────────────────────────────
// Классификаторы
// ─────────────────────────────────────────────────────────────

export function ruleAffectsSkill(rule: MythicRule, slug: string, actor: ActorPF2e): boolean {
    const selectors = effectiveSelectors(rule);

    const isLore =
        (actor as any).skills?.[slug]?.lore === true ||
        (actor as any).system?.skills?.[slug]?.lore === true;

    const matchesSelector =
        selectors.includes("all") ||
        selectors.includes("skill-check") ||
        selectors.includes(slug) ||
        (isLore && selectors.includes("lore-skill-check"));

    if (!matchesSelector) return false;

    const ctx = [`skill:${slug}`, "skill-check", `check:statistic:${slug}`];
    if (isLore) ctx.push("lore-skill-check");
    return testPredicate(rule, actor, ctx);
}

export function ruleAffectsSave(rule: MythicRule, slug: string, actor: ActorPF2e): boolean {
    const selectors = effectiveSelectors(rule);
    if (
        !selectors.includes("all") &&
        !selectors.includes("saving-throw") &&
        !selectors.includes(slug)
    ) {
        return false;
    }
    return testPredicate(rule, actor, [`saving-throw:${slug}`, "saving-throw"]);
}

export function ruleAffectsPerception(rule: MythicRule, actor: ActorPF2e): boolean {
    const selectors = effectiveSelectors(rule);
    if (
        !selectors.includes("all") &&
        !selectors.includes("perception") &&
        !selectors.includes("perception-check")
    ) {
        return false;
    }
    return testPredicate(rule, actor, ["perception", "perception-check", "check:statistic:perception"]);
}

export function ruleAffectsInitiative(rule: MythicRule, actor: ActorPF2e): boolean {
    const selectors = effectiveSelectors(rule);
    if (
        !selectors.includes("all") &&
        !selectors.includes("initiative") &&
        !selectors.includes("initiative-check")
    ) {
        return false;
    }

    const initiativeSlug = (actor as any).system?.initiative?.statistic;
    const ctx: string[] = ["initiative", "initiative-check", "check:type:initiative"];
    if (initiativeSlug) {
        ctx.push(`check:statistic:${initiativeSlug}`, `skill:${initiativeSlug}`);
        if (initiativeSlug === "perception") ctx.push("perception", "perception-check");
    }
    return testPredicate(rule, actor, ctx);
}

export function ruleAffectsSpellcasting(rule: MythicRule, actor: ActorPF2e): boolean {
    const selectors = effectiveSelectors(rule);
    const hasSelector =
        selectors.includes("all") ||
        selectors.some(
            (s) =>
                s === "spell-attack" ||
                s === "spell-attack-roll" ||
                s === "spell-dc" ||
                s === "spellcasting",
        );
    if (!hasSelector) return false;
    return testPredicate(rule, actor, ["spell-attack", "spell-attack-roll", "spell-dc", "spellcasting"]);
}

export function ruleAffectsAttackForCategory(
    rule: MythicRule,
    category: string | undefined,
    actor: ActorPF2e,
): boolean {
    const selectors = effectiveSelectors(rule);
    const hasSelector =
        selectors.includes("all") ||
        selectors.some((s) => s === "attack" || s === "attack-roll" || s.startsWith("attack:"));
    if (!hasSelector) return false;

    const ctx = ["attack", "attack-roll"];
    if (category) ctx.push(`attack:${category}`);
    if (category === "advanced") ctx.push("attack:martial");

    return testPredicate(rule, actor, ctx);
}

export function ruleAffectsAttack(rule: MythicRule, actor: ActorPF2e): boolean {
    for (const cat of ["martial", "simple", "unarmed", "advanced"]) {
        if (ruleAffectsAttackForCategory(rule, cat, actor)) return true;
    }
    return false;
}

export function ruleAffectsClassDC(rule: MythicRule, actor: ActorPF2e): boolean {
    const selectors = effectiveSelectors(rule);
    const hasSelector =
        selectors.includes("all") || selectors.some((s) => s === "class-dc" || s === "class");
    if (!hasSelector) return false;
    return testPredicate(rule, actor, ["class-dc", "class"]);
}

// ─────────────────────────────────────────────────────────────
// Матчинг roll (для chat-cards)
// ─────────────────────────────────────────────────────────────

export function ruleMatchesRoll(rule: MythicRule, rollOptions: Set<string>): boolean {
    const selectors = effectiveSelectors(rule);
    if (selectors.length === 0) return false;

    let matched = false;
    for (const sel of selectors) {
        if (sel === "all") { matched = true; break; }
        if (sel === "skill-check" || sel === "skill") {
            if ([...rollOptions].some((o) => o.startsWith("skill:")) || rollOptions.has("check:statistic")) {
                matched = true; break;
            }
        }
        if (sel === "saving-throw") {
            if (rollOptions.has("saving-throw") || [...rollOptions].some((o) => o.startsWith("saving-throw:"))) {
                matched = true; break;
            }
        }
        if (sel === "attack" || sel === "attack-roll") {
            if (rollOptions.has("attack") || rollOptions.has("attack-roll") || [...rollOptions].some((o) => o.startsWith("attack:"))) {
                matched = true; break;
            }
        }
        if (sel === "perception" || sel === "perception-check") {
            if (rollOptions.has("perception") || rollOptions.has("perception-check") || rollOptions.has("check:statistic:perception")) {
                matched = true; break;
            }
        }
        if (sel === "initiative" || sel === "initiative-check") {
            if (rollOptions.has("initiative") || rollOptions.has("initiative-check") || rollOptions.has("check:type:initiative")) {
                matched = true; break;
            }
        }
        if (
            rollOptions.has(sel) ||
            rollOptions.has(`skill:${sel}`) ||
            rollOptions.has(`saving-throw:${sel}`) ||
            rollOptions.has(`attack:${sel}`) ||
            rollOptions.has(`check:statistic:${sel}`)
        ) {
            matched = true; break;
        }
    }
    if (!matched) return false;

    const predicate = getPredicate(rule);
    if (!predicate) return true;
    try {
        return predicate.test(rollOptions);
    } catch {
        return false;
    }
}