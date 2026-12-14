import { RESOURCE_SLUG } from "./constants";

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

export interface ConnectedBonusResult {
    found: boolean;
    bonusApplied: boolean;
    delta: number;
    dieValue: number | null;
    isNat1: boolean;
}

export function bumpFormula(formula: string, delta: number): string {
    const m = /^(.*?)\s*([+-])\s*(\d+)$/.exec(formula);
    if (!m) return formula;
    const num = parseInt(m[3], 10) * (m[2] === "-" ? -1 : 1) + delta;
    return `${m[1]} ${num >= 0 ? "+" : "-"} ${Math.abs(num)}`;
}

export function applyConnectedBonus(roll: any): ConnectedBonusResult {
    const d20 = findD20Term(roll);
    if (!d20) {
        return { found: false, bonusApplied: false, delta: 0, dieValue: null, isNat1: false };
    }

    const active = d20.results.find((r: any) => r.active && !r.discarded);
    if (!active) {
        return { found: false, bonusApplied: false, delta: 0, dieValue: null, isNat1: false };
    }

    const dieValue = active.result;
    const isNat1 = dieValue === 1;

    if (dieValue >= 1 && dieValue <= 10) {
        roll._total = (roll._total ?? 0) + 10;
        if (typeof roll._formula === "string") {
            roll._formula = bumpFormula(roll._formula, 10);
        }
        if (roll.options) {
            if (typeof roll.options.totalModifier === "number") {
                roll.options.totalModifier += 10;
            }
            // Marker for reroll-time cleanup (see mythic-reroll.ts).
            roll.options.connectedBonusApplied = 10;
        }
        return { found: true, bonusApplied: true, delta: 10, dieValue, isNat1 };
    }

    return { found: true, bonusApplied: false, delta: 0, dieValue, isNat1 };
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

export function readSourceRolls(message: any): any[] {
    const raw = message._source?.rolls;
    if (!Array.isArray(raw)) return [];
    return raw
        .map((r: any) => {
            if (typeof r === "string") {
                try { return JSON.parse(r); } catch { return null; }
            }
            return r;
        })
        .filter((r): r is any => r !== null);
}

export function writeSourceRolls(message: any, rolls: any[]): void {
    message.updateSource({ rolls: rolls.map((r) => JSON.stringify(r)) });
    delete message._rolls;
}

/** Extract all roll options from a message: flags, roll.options, _source. */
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