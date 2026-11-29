// src/features/spellshape-empowerment.ts
import { MODULE_ID } from "../constants";
import { extractAllRollOptions, toArray } from "../utils";

const EMPOWERMENT_OPTION = "spellshape:empowerment";
const MAX_SPELL_RANK = 10;

export function applyEmpowerment(message: any): void {
    const srcPf2e = message._source?.flags?.pf2e ?? message.flags?.pf2e ?? {};
    const contextType = srcPf2e.context?.type;
    const hasCasting = !!srcPf2e.casting;
    if (contextType !== "spell-cast" && !hasCasting) return;

    const options = extractAllRollOptions(message);
    if (!options.has(EMPOWERMENT_OPTION)) return;

    const actor = message.actor ?? message.speakerActor;
    if (!actor) return;

    const maxRank = Math.min(MAX_SPELL_RANK, Math.ceil(actor.level / 2));
    const currentRank = srcPf2e.origin?.castRank ?? 0;
    if (currentRank >= maxRank) return;

    // ── context.options: убираем старые item:rank:N / item:level:N ──
    const ctxOpts = toArray<string>(srcPf2e.context?.options).slice();
    const filteredOpts = ctxOpts.filter(
        (o) => !o.startsWith("item:rank:") && !o.startsWith("item:level:"),
    );
    const newRankOpt = `item:rank:${maxRank}`;
    const newLevelOpt = `item:level:${maxRank}`;
    if (!filteredOpts.includes(newRankOpt)) filteredOpts.push(newRankOpt);
    if (!filteredOpts.includes(newLevelOpt)) filteredOpts.push(newLevelOpt);

    // ── content: подменяем data-cast-rank и заголовок "Spell N" ──
    const rawContent =
        (message as any)._source?.content ?? (message as any).content ?? "";
    const patchedContent =
        typeof rawContent === "string" && rawContent.length > 0
            ? patchSpellRankContent(rawContent, maxRank)
            : rawContent;

    message.updateSource({
        ...(patchedContent !== rawContent ? { content: patchedContent } : {}),
        flags: {
            ...(message._source?.flags ?? message.flags ?? {}),
            pf2e: {
                ...srcPf2e,
                origin: { ...(srcPf2e.origin ?? {}), castRank: maxRank },
                context: { ...(srcPf2e.context ?? {}), options: filteredOpts },
            },
        },
    });

    console.debug(
        `${MODULE_ID} | Empowerment: castRank ${currentRank} → ${maxRank}`,
    );
}


function patchSpellRankContent(content: string, newRank: number): string {
    const match = content.match(/data-cast-rank="(\d+)"/);
    const contentRank = match ? Number(match[1]) : 0;
    if (contentRank <= 0 || contentRank >= newRank) return content;

    return content
        .replaceAll(
            `data-cast-rank="${contentRank}"`,
            `data-cast-rank="${newRank}"`,
        )
        .replace(
            new RegExp(
                `(<h4 class="rank[^"]*">[^<]*?)\\b${contentRank}\\b(\\s*<\\/h4>)`,
                "g",
            ),
            `$1${newRank}$2`,
        );
}

Hooks.on("preCreateChatMessage", (message) => {
    applyEmpowerment(message);
});