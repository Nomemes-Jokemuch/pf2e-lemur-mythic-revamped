export type CheckMessageLike = ChatMessagePF2e & {
    isAttackRoll?: boolean;
    isHealingRoll?: boolean;
    isReroll?: boolean;
};

export type RerollHookResource =
    | { slug: string; value: number; label: string }
    | undefined;

export type RerollHookOptions = {
    keep?: "new" | "higher" | "lower";
};