import { computeDegree, resolveDegreeAdjustments, DOS_KEYS } from "../rules/degree";

// ═══════════════════════════════════════════════════════════════
// Degree-of-success recomputation
// ═══════════════════════════════════════════════════════════════

export function recomputeDegreeOfSuccess(m: any): void {
    const src = m._source;
    const ctx = src?.flags?.pf2e?.context;
    if (!ctx?.dc) return;

    const rolls: any[] = m.rolls;
    if (!Array.isArray(rolls) || rolls.length === 0) return;

    const roll = rolls[0];
    const die = roll.dice?.find(
        (d: any) => d instanceof foundry.dice.terms.Die && d.faces === 20,
    );
    const dieResult =
        die?.results?.find((r: any) => r.active && !r.discarded)?.result ?? 1;

    const rawAdjustments: any[] | undefined = ctx.__mrDosAdjustments;
    const dosAdjustments = rawAdjustments
        ? resolveDegreeAdjustments(
              rawAdjustments,
              Array.isArray(ctx.options) ? ctx.options : [],
              dieResult,
              roll.total,
          ) ?? ctx.dosAdjustments
        : ctx.dosAdjustments;

    const { value, unadjusted } = computeDegree(
        roll.total,
        dieResult,
        ctx.dc.value,
        dosAdjustments,
    );

    const newOutcome = DOS_KEYS[value];
    const newUnadjusted = DOS_KEYS[unadjusted];

    for (const r of rolls) {
        if (r.options) r.options.degreeOfSuccess = value;
    }
    const serialized = rolls.map((r: any) => JSON.stringify(r.toJSON()));

    let newFlavor = src.flavor;
    if (typeof newFlavor === "string") {
        const scope = ctx.dc.scope === "attack" ? "Attack" : "Check";
        const newLabel = game.i18n.localize(
            `PF2E.Check.Result.Degree.${scope}.${newOutcome}`,
        );
        const offsetStr = new Intl.NumberFormat(game.i18n.lang, {
            maximumFractionDigits: 0,
            signDisplay: "always",
            useGrouping: false,
        }).format(roll.total - ctx.dc.value);

        newFlavor = newFlavor.replace(
            /<div class="result degree-of-success">([\s\S]*?)<\/div>/,
            (match, inner) => {
                let i = inner.replace(
                    /<span class="(?:critical-failure|criticalFailure|failure|success|critical-success|criticalSuccess)">[^<]*<\/span>/,
                    `<span class="${newOutcome}">${newLabel}</span>`,
                );
                i = i.replace(
                    /(<span data-whose="opposer">[^<]*?)[+-]\d+/,
                    `$1${offsetStr}`,
                );
                return `<div class="result degree-of-success">${i}</div>`;
            },
        );
    }

    m.updateSource({
        rolls: serialized,
        flavor: newFlavor,
        flags: {
            ...src.flags,
            pf2e: {
                ...src.flags.pf2e,
                context: {
                    ...ctx,
                    dosAdjustments,
                    outcome: newOutcome,
                    unadjustedOutcome: newUnadjusted,
                },
            },
        },
    });
    delete m._rolls;
}