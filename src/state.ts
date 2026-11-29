// ─────────────────────────────────────────────────────────────
// Force-connected reroll
// ─────────────────────────────────────────────────────────────

const FORCE_CONNECTED_TIMEOUT_MS = 5_000;

let forceConnected = false;
let forceConnectedTimeout: ReturnType<typeof setTimeout> | null = null;

export function markForceConnected(): void {
    forceConnected = true;
    if (forceConnectedTimeout !== null) {
        clearTimeout(forceConnectedTimeout);
    }
    forceConnectedTimeout = setTimeout(() => {
        forceConnected = false;
        forceConnectedTimeout = null;
    }, FORCE_CONNECTED_TIMEOUT_MS);
}

export function consumeForceConnected(): boolean {
    const wasSet = forceConnected;
    clearForceConnected();
    return wasSet;
}

export function clearForceConnected(): void {
    forceConnected = false;
    if (forceConnectedTimeout !== null) {
        clearTimeout(forceConnectedTimeout);
        forceConnectedTimeout = null;
    }
}

export type PendingRollKind = "mythic" | "connected";

interface PendingRollEntry {
    kind: PendingRollKind;
    setAt: number;
}

const PENDING_TIMEOUT_MS = 5_000;
const pendingRolls = new Map<string, PendingRollEntry>();

export function setPendingRollForActor(actorId: string, kind: PendingRollKind): void {
    const now = Date.now();
    pendingRolls.set(actorId, { kind, setAt: now });

    // Safety: if the roll pipeline never reaches preCreateChatMessage
    // (e.g. user cancels the roll dialog), clean up after the timeout.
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
// Roll-in-progress guard
// ─────────────────────────────────────────────────────────────

let rollInProgress = false;

export function tryStartRoll(): boolean {
    if (rollInProgress) return false;
    rollInProgress = true;
    return true;
}

export function endRoll(): void {
    rollInProgress = false;
}