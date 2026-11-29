import type * as PF2e from "@7h3laughingman/pf2e-types";

declare global {
    type ActorPF2e       = PF2e.ActorPF2e;
    type CharacterPF2e   = PF2e.CharacterPF2e;
    type NPCpf2e         = PF2e.NPCpf2e;
    type ItemPF2e        = PF2e.ItemPF2e;
    type ChatMessagePF2e = PF2e.ChatMessagePF2e;
    type ActorSheetPF2e<T extends PF2e.ActorPF2e = PF2e.ActorPF2e> =
        PF2e.ActorSheetPF2e<T>;
}

export {};