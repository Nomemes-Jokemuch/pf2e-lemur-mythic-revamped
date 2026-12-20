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

export function getMythicMessageFlags(message: any): MythicMessageFlags {
    const raw = message.flags?.[MODULE_ID];
    const parsed = zMythicMessageFlags.safeParse(raw);
    return parsed.success ? parsed.data : {};
}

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

export function invalidateRollsCache(message: any): void {
    delete message._rolls;
}