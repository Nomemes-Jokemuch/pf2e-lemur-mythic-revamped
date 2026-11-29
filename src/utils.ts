import { MODULE_ID, MIN_D20, RESOURCE_SLUG } from "./constants";

export function toArray<T = unknown>(v: unknown): T[] {
    if (!v) return [];
    if (Array.isArray(v)) return v as T[];
    if (v instanceof Set) return [...v] as T[];
    if (
        typeof v === "object" &&
        v !== null &&
        (v as any).__type === "Set" &&
        Array.isArray((v as any).value)
    ) {
        return (v as any).value as T[];
    }
    return [];
}

export const isD20Term = (d: unknown): d is foundry.dice.terms.Die =>
    d instanceof foundry.dice.terms.Die && d.faces === 20;

export const findD20Term = (roll: any): foundry.dice.terms.Die | null =>
    roll?.dice?.find(isD20Term) ?? null;

export function raiseD20ToMin(roll: any): { found: boolean; delta: number } {
    const d20 = findD20Term(roll);
    if (!d20) return { found: false, delta: 0 };

    let delta = 0;
    for (const result of d20.results as Array<{
        active: boolean;
        discarded?: boolean;
        result: number;
    }>) {
        if (!result.active || result.discarded) continue;
        if (result.result < MIN_D20) {
            delta += MIN_D20 - result.result;
            result.result = MIN_D20;
        }
    }
    if (delta > 0) {
        (roll as any)._total = ((roll as any)._total ?? 0) + delta;
    }
    return { found: true, delta };
}

export function setModuleFlag(
    message: { flags?: Record<string, any>; updateSource: (data: any) => void },
    patch: Record<string, unknown>,
): void {
    message.updateSource({
        flags: {
            ...(message.flags ?? {}),
            [MODULE_ID]: {
                ...((message.flags ?? {})[MODULE_ID] ?? {}),
                ...patch,
            },
        },
    });
}

export function hasMythicPoints(actor: any): boolean {
    return (actor?.getResource?.(RESOURCE_SLUG)?.value ?? 0) >= 1;
}

export async function spendMythicPoint(actor: any): Promise<void> {
    const r = actor?.getResource?.(RESOURCE_SLUG);
    if (!r) return;
    await actor.updateResource(RESOURCE_SLUG, r.value - 1);
}

export function rootOf(html: any): HTMLElement {
    if (html instanceof jQuery) return (html as any)[0] as HTMLElement;
    return html as HTMLElement;
}

// ─────────────────────────────────────────────────────────────
// _source.rolls — это string[] (JSON-сериализованные Roll).
// Читаем/пишем через эти хелперы, чтобы не путать с m.rolls (Roll[]).
// ─────────────────────────────────────────────────────────────

export function readSourceRolls(message: any): any[] {
    const raw = message._source?.rolls;
    if (!Array.isArray(raw)) return [];
    return raw.map((r: any) => {
        if (typeof r === "string") {
            try {
                return JSON.parse(r);
            } catch {
                return null;
            }
        }
        return r;
    }).filter((r): r is any => r !== null);
}

export function writeSourceRolls(message: any, rolls: any[]): void {
    message.updateSource({
        rolls: rolls.map((r) => JSON.stringify(r)),
    });
    delete message._rolls;
}

/**
 * Извлекает ВСЕ roll options из сообщения: flags, rolls[i].options, _source.
 * Единая точка правды — используется и в preCreate, и в render.
 */
export function extractAllRollOptions(message: any): Set<string> {
    const result = new Set<string>();

    for (const o of toArray<string>(message.flags?.pf2e?.context?.options)) {
        result.add(o);
    }

    for (const roll of message.rolls ?? []) {
        const raw = (roll as any)?.options;
        for (const o of toArray<string>(raw?.rollOptions)) result.add(o);
        for (const o of toArray<string>(raw?.options)) result.add(o);
        for (const o of toArray<string>(raw)) result.add(o);
    }

    const srcRolls = message._source?.rolls;
    if (Array.isArray(srcRolls)) {
        for (const r of srcRolls) {
            for (const o of toArray<string>(r.options?.rollOptions)) result.add(o);
            for (const o of toArray<string>(r.options?.options)) result.add(o);
        }
    }

    return result;
}

/**
 * Инжектит roll options в flags.pf2e.context.options.
 */
export function injectRollOptions(m: any, options: string[]): void {
    if (options.length === 0) return;

    const oldFlags = m.flags ?? {};
    const oldPf2e = oldFlags.pf2e ?? {};
    const oldContext = oldPf2e.context ?? {};
    const contextOpts = toArray<string>(oldContext.options).slice();

    let changed = false;
    for (const opt of options) {
        if (!contextOpts.includes(opt)) {
            contextOpts.push(opt);
            changed = true;
        }
    }
    if (!changed) return;

    m.updateSource({
        flags: {
            ...oldFlags,
            pf2e: {
                ...oldPf2e,
                context: { ...oldContext, options: contextOpts },
            },
        },
    });
}