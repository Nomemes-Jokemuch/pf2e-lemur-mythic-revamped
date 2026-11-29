import {
    CharacterPF2e,
    getRuleElementCls,
    ModelPropsFromRESchema,
    RuleElement,
    RuleElementSchema,
} from "foundry-helpers";
import { MODULE_ID } from "../constants";

export type MythicIconKind = "mythic" | "connected";

type MythicIconSchema = RuleElementSchema & {
    /** Одиночный selector — альтернатива `selectors` для одного значения. */
    selector: foundry.data.fields.StringField<string, string, false, false, false>;
    selectors: foundry.data.fields.ArrayField<
        foundry.data.fields.StringField<string, string, true, false, false>
    >;
    icon: foundry.data.fields.StringField<
        MythicIconKind,
        MythicIconKind,
        true,
        false,
        false
    >;
};

function createMythicIconRuleElement() {
    class MythicIconRuleElement extends getRuleElementCls()<MythicIconSchema> {
        constructor(source: any, options: any) {
            super(source, options);

            if (
                typeof source?.selector === "string" &&
                source.selector.length > 0 &&
                this.selectors.length === 0
            ) {
                (this.selectors as unknown as string[]) = [source.selector];
            }
        }

        static override defineSchema(): MythicIconSchema {
            const fields = foundry.data.fields;
            return {
                ...super.defineSchema(),
                selector: new fields.StringField({
                    required: false,
                    blank: false,
                    initial: undefined,
                }),
                selectors: new fields.ArrayField(
                    new fields.StringField({
                        required: true,
                        nullable: false,
                        blank: false,
                    }),
                ),
                icon: new fields.StringField({
                    required: true,
                    nullable: false,
                    blank: false,
                    choices: ["mythic", "connected"],
                    initial: "mythic",
                }),
            } as unknown as MythicIconSchema;
        }

        // Механики нет — только данные для визуала и chat-cards.
        // Визуал читает `selectors` уже resolved через `matcher.effectiveSelectors`.
    }

    interface MythicIconRuleElement
        extends RuleElement<MythicIconSchema>,
            ModelPropsFromRESchema<MythicIconSchema> {
        get actor(): CharacterPF2e;
    }

    return MythicIconRuleElement;
}

Hooks.once("init", () => {
    const custom = (game.pf2e as any)?.RuleElements?.custom;
    if (!custom) {
        console.warn(
            `${MODULE_ID} | game.pf2e.RuleElements.custom is not available.`,
        );
        return;
    }

    custom.MythicIcon = createMythicIconRuleElement();
    console.log(`${MODULE_ID} | MythicIcon RE registered.`);
});