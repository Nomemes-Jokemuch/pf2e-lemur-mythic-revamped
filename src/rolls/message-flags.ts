import { z } from "foundry-helpers";
import { MODULE_ID } from "../constants";

// ─── Schema ─────────────────────────────────────────────────

export const zMythicMessageFlags = z.object({
    mythicRoll: z.boolean().optional(),
    connectedRoll: z.boolean().optional(),
    connectedReroll: z.boolean().optional(),
});
export type MythicMessageFlags = z.infer<typeof zMythicMessageFlags>;

// ─── Read / write ───────────────────────────────────────────

/** Read our module's flags from a ChatMessage with Zod validation. */
export function getMythicMessageFlags(message: any): MythicMessageFlags {
    const raw = message.flags?.[MODULE_ID];
    const parsed = zMythicMessageFlags.safeParse(raw);
    return parsed.success ? parsed.data : {};
}

/**
 * Merge a patch into our module's flags on a ChatMessage.
 *
 * Uses updateSource with a nested object — this deep-merges into
 * `_source.flags[MODULE_ID]` and leaves every other module's flags
 * untouched. We intentionally re-read `_source` here rather than
 * taking a snapshot outside, so patches compound correctly when
 * called multiple times in the same preCreate handler.
 */
export function setMythicMessageFlags(
    message: any,
    patch: Partial<MythicMessageFlags>,
): void {
    const current =
        (message._source?.flags?.[MODULE_ID] as
            | Record<string, unknown>
            | undefined) ?? {};
    message.updateSource({
        flags: {
            [MODULE_ID]: { ...current, ...patch },
        },
    });
}

/**
 * After `updateSource({ rolls })`, the ChatMessage rolls cache
 * (`_rolls`) is stale. Delete it so the next `message.rolls` read
 * re-parses from the updated `_source.rolls`.
 *
 * See `ChatMessage#rolls` in Foundry: it caches `Roll.fromJSON`
 * results in `_rolls` and only re-parses when `_rolls` is undefined.
 * There is no public API to invalidate this cache, so we touch the
 * private field directly — documented here to make the workaround
 * findable if a Foundry update ever renames it.
 */
export function invalidateRollsCache(message: any): void {
    delete message._rolls;
}