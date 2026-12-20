import { ActorPF2e } from "foundry-helpers";

export const DOS_KEYS = ["criticalFailure", "failure", "success", "criticalSuccess"] as const;

export interface DegreeAdjustmentEntry {
    label: string;
    amount: number | (typeof DOS_KEYS)[number];
}

export type DegreeAdjustmentsRecord = Partial<
    Record<"all" | (typeof DOS_KEYS)[number], DegreeAdjustmentEntry>
>;

export interface RawDegreeAdjustment {
    adjustments: DegreeAdjustmentsRecord;
    predicate?: unknown;
    options?: string[] | null;
}

export function resolveDegreeAdjustments(
    raw: RawDegreeAdjustment[] | null | undefined,
    rollOptions: Iterable<string>,
    dieResult: number,
    rollTotal: number,
): DegreeAdjustmentsRecord | undefined {
    if (!raw?.length) return undefined;

    const PredicateCls = (game.pf2e as any)?.Predicate;
    if (typeof PredicateCls !== "function") return undefined;

    const postRollOptions = [
        `check:total:${rollTotal}`,
        `check:total:natural:${dieResult}`,
    ];
    const baseOptions = new Set<string>([...postRollOptions, ...rollOptions]);
    const record: DegreeAdjustmentsRecord = {};

    for (const adj of raw) {
        let predicate: { test(o: Set<string>): boolean } | null = null;
        try {
            predicate = adj.predicate ? new PredicateCls(adj.predicate) : null;
        } catch { /* malformed predicate — skip */ }

        const testOptions = adj.options
            ? new Set<string>([...postRollOptions, ...adj.options])
            : baseOptions;

        if (predicate && !predicate.test(testOptions)) continue;

        for (const outcome of ["all", ...DOS_KEYS] as const) {
            const entry = adj.adjustments?.[outcome];
            if (entry) record[outcome] = { ...entry };
        }
    }

    return record;
}

export function computeDegree(
    rollTotal: number,
    dieResult: number,
    dcValue: number,
    dosAdjustments: DegreeAdjustmentsRecord | null | undefined,
    ignoreNat1 = false,
): { value: number; unadjusted: number } {
    
    let base: number;
    if (rollTotal - dcValue >= 10) base = 3;
    else if (dcValue - rollTotal >= 10) base = 0;
    else if (rollTotal >= dcValue) base = 2;
    else base = 1;

    let unadjusted: number;
    if (dieResult === 20) {
        unadjusted = Math.min(base + 1, 3);
    } else if (dieResult === 1 && !ignoreNat1) {
        unadjusted = Math.max(base - 1, 0);
    } else {
        unadjusted = base;
    }

    let value = unadjusted;
    if (dosAdjustments) {
        for (const key of ["all", DOS_KEYS[unadjusted]] as const) {
            const adj = dosAdjustments[key];
            if (!adj?.amount) continue;
            if (unadjusted === 3 && adj.amount === 1) break;
            if (unadjusted === 0 && adj.amount === -1) break;
            if (typeof adj.amount === "number") {
                value = Math.max(0, Math.min(3, unadjusted + adj.amount));
            } else {
                const idx = DOS_KEYS.indexOf(adj.amount);
                if (idx >= 0) value = idx;
            }
            break;
        }
    }
    return { value, unadjusted };
}