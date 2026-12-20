// ─────────────────────────────────────────────────────────────
// Flag-with-timeout helper
// ─────────────────────────────────────────────────────────────

function createFlagWithTimeout(timeoutMs: number) {
    let flag = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    return {
        mark(): void {
            flag = true;
            if (timer !== null) clearTimeout(timer);
            timer = setTimeout(() => {
                flag = false;
                timer = null;
            }, timeoutMs);
        },
        consume(): boolean {
            const wasSet = flag;
            flag = false;
            if (timer !== null) {
                clearTimeout(timer);
                timer = null;
            }
            return wasSet;
        },
        clear(): void {
            flag = false;
            if (timer !== null) {
                clearTimeout(timer);
                timer = null;
            }
        },
    };
}

const PENDING_TIMEOUT_MS = 5_000;

// ─────────────────────────────────────────────────────────────
// Force-connected reroll
// ─────────────────────────────────────────────────────────────

const forceConnected = createFlagWithTimeout(PENDING_TIMEOUT_MS);

export const markForceConnected = forceConnected.mark;
export const consumeForceConnected = forceConnected.consume;
export const clearForceConnected = forceConnected.clear;

// ─────────────────────────────────────────────────────────────
// Pending roll kind (dialog buttons / mini-icon badges)
// ─────────────────────────────────────────────────────────────

export type PendingRollKind = "mythic" | "connected";

interface PendingRollEntry {
    kind: PendingRollKind;
    setAt: number;
}

const pendingRolls = new Map<string, PendingRollEntry>();

export function setPendingRollForActor(actorId: string, kind: PendingRollKind): void {
    pendingRolls.set(actorId, { kind, setAt: Date.now() });
    setTimeout(() => {
        const entry = pendingRolls.get(actorId);
        if (entry && Date.now() - entry.setAt >= PENDING_TIMEOUT_MS) {
            pendingRolls.delete(actorId);
        }
    }, PENDING_TIMEOUT_MS);
}

export function peekPendingRollForActor(actorId: string): PendingRollKind | null {
    const entry = pendingRolls.get(actorId);
    if (!entry) return null;
    if (Date.now() - entry.setAt >= PENDING_TIMEOUT_MS) {
        pendingRolls.delete(actorId);
        return null;
    }
    return entry.kind;
}

export function consumePendingRollForActor(actorId: string): PendingRollKind | null {
    const entry = pendingRolls.get(actorId);
    if (!entry) return null;
    pendingRolls.delete(actorId);
    return entry.kind;
}

export function clearPendingRollForActor(actorId: string): void {
    pendingRolls.delete(actorId);
}

// ─────────────────────────────────────────────────────────────
// Pending connected reroll (Toolbelt / context-menu flows)
// ─────────────────────────────────────────────────────────────

const pendingConnectedReroll = createFlagWithTimeout(PENDING_TIMEOUT_MS);

export const markPendingConnectedReroll = pendingConnectedReroll.mark;
export const consumePendingConnectedReroll = pendingConnectedReroll.consume;