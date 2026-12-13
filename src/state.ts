// Per-client module state. NOT actor flags — these values survive only
// during short synchronous windows inside a single click handler.
// For cross-session state, use actor flags instead.

// ─────────────────────────────────────────────────────────────
// Force-connected reroll
// ─────────────────────────────────────────────────────────────

const FORCE_CONNECTED_TIMEOUT_MS = 5_000;

let forceConnected = false;
let forceConnectedTimeout: ReturnType<typeof setTimeout> | null = null;

export function markForceConnected(): void {
    forceConnected = true;
    if (forceConnectedTimeout !== null) clearTimeout(forceConnectedTimeout);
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

// ─────────────────────────────────────────────────────────────
// Pending roll kind (dialog buttons / mini-icon badges)
// ─────────────────────────────────────────────────────────────

export type PendingRollKind = "mythic" | "connected";

interface PendingRollEntry {
    kind: PendingRollKind;
    setAt: number;
}

const PENDING_TIMEOUT_MS = 5_000;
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

let pendingConnectedReroll = false;
let pendingConnectedRerollTimeout: ReturnType<typeof setTimeout> | null = null;

export function markPendingConnectedReroll(): void {
    pendingConnectedReroll = true;
    if (pendingConnectedRerollTimeout !== null) clearTimeout(pendingConnectedRerollTimeout);
    pendingConnectedRerollTimeout = setTimeout(() => {
        pendingConnectedReroll = false;
        pendingConnectedRerollTimeout = null;
    }, 5_000);
}

export function consumePendingConnectedReroll(): boolean {
    const wasSet = pendingConnectedReroll;
    pendingConnectedReroll = false;
    if (pendingConnectedRerollTimeout !== null) {
        clearTimeout(pendingConnectedRerollTimeout);
        pendingConnectedRerollTimeout = null;
    }
    return wasSet;
}