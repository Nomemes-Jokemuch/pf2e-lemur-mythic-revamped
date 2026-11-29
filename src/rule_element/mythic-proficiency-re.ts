import {
    CharacterPF2e,
    getRuleElementCls,
    ModelPropsFromRESchema,
    RuleElement,
    RuleElementSchema,
} from "foundry-helpers";
import { MODULE_ID } from "../constants";

type MythicProficiencySchema = RuleElementSchema & {
    /** Одиночный selector — альтернатива `selectors` для одного значения. */
    selector: foundry.data.fields.StringField<string, string, false, false, false>;
    selectors: foundry.data.fields.ArrayField<
        foundry.data.fields.StringField<string, string, true, false, false>
    >;
    connected: foundry.data.fields.BooleanField<
        boolean,
        boolean,
        false,
        false,
        true
    >;
};

const registeredThisCycle = new WeakMap<object, Set<string>>();

function createMythicProficiencyRuleElement() {
    class MythicProficiencyRuleElement extends getRuleElementCls()<MythicProficiencySchema> {
        constructor(source: any, options: any) {
            super(source, options);

            // `selector` — shorthand для `selectors: [X]`, если selectors пуст
            if (
                typeof source?.selector === "string" &&
                source.selector.length > 0 &&
                this.selectors.length === 0
            ) {
                (this.selectors as unknown as string[]) = [source.selector];
            }
        }

        static override defineSchema(): MythicProficiencySchema {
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
                connected: new fields.BooleanField({
                    required: false,
                    nullable: false,
                    initial: false,
                }),
            } as unknown as MythicProficiencySchema;
        }

        override beforePrepareData(): void {
            
            if (this.invalid) return;

            const actor = this.actor;
            if (!actor?.isOfType("character", "npc")) return;

            const rawSelectors = this.selectors as unknown as string[];
            if (!Array.isArray(rawSelectors) || rawSelectors.length === 0) {
                console.warn(
                    `${MODULE_ID} | MythicProficiency: no selectors on "${this.item.name}"`,
                );
                return;
            }
            // resolveInjectedProperties раскрывает {item|...} / {actor|...}
            const selectors = rawSelectors.map((s) =>
                String(this.resolveInjectedProperties(s)),
            );

            const predicate = (this as any).predicate as
                | { test(opts: Set<string> | string[]): boolean }
                | undefined;
            const hasPredicate =
                !!predicate && typeof predicate.test === "function";

            const ModifierCls = (game.pf2e as any)?.Modifier;
            if (typeof ModifierCls !== "function") {
                console.warn(`${MODULE_ID} | game.pf2e.Modifier not available`);
                return;
            }


            const synthetics = (actor as any).synthetics;
            if (!synthetics?.modifiers) return;

            let registered = registeredThisCycle.get(synthetics);
            if (!registered) {
                registered = new Set();
                registeredThisCycle.set(synthetics, registered);
            }
            const ruleKey = `${this.item.id}:${this.sourceIndex ?? -1}`;
            if (registered.has(ruleKey)) return;
            registered.add(ruleKey);

            for (const selector of selectors) {
                const list = (synthetics.modifiers[selector] ??= []);
                list.push((options?: { test?: Set<string> | string[] }) => {
                    // ✅ правильное извлечение roll options из DeferredValueParams
                    const rollOptions = (() => {
                        const test = options?.test;
                        if (test instanceof Set) return test;
                        if (Array.isArray(test)) {
                            const strings = test.filter((x): x is string => typeof x === "string");
                            if (strings.length === test.length) return new Set(strings);
                        }
                        try {
                            return new Set(this.actor.getRollOptions());
                        } catch {
                            return new Set<string>();
                        }
                    })();

                    if (hasPredicate && !predicate!.test(rollOptions)) {
                        return null;
                    }

                    // ✅ return + new ModifierCls, newValue читается при каждом вызове
                    return new ModifierCls({
                        modifier: 10 + this.actor.level,
                        slug: "proficiency",
                        type: "proficiency",
                        label: "Mythic",
                    });
                });
            }

            console.debug(
                `[${MODULE_ID}] MythicProficiency: registered "${this.item.name}" ` +
                    `(selectors=[${selectors.join(", ")}], predicate=${hasPredicate ? "yes" : "no"})`,
            );
        }
    }

    interface MythicProficiencyRuleElement
        extends RuleElement<MythicProficiencySchema>,
            ModelPropsFromRESchema<MythicProficiencySchema> {
        get actor(): CharacterPF2e;
    }

    return MythicProficiencyRuleElement;
}

Hooks.once("init", () => {
    const custom = (game.pf2e as any)?.RuleElements?.custom;
    if (!custom) {
        console.warn(
            `${MODULE_ID} | game.pf2e.RuleElements.custom is not available.`,
        );
        return;
    }

    custom.MythicProficiency = createMythicProficiencyRuleElement();
    console.log(`${MODULE_ID} | MythicProficiency RE registered.`);
});