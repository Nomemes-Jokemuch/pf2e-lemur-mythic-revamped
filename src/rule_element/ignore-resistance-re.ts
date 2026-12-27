// src/rule_element/ignore-resistance-re.ts
//
// Custom RuleElement: IgnoreResistance
// Key: "IgnoreResistance" (registered in game.pf2e.RuleElements.custom)
//
// Пример конфига на фите (item.system.slug === "fffire-ignore"):
// {
//     "key": "IgnoreResistance",
//     "resistanceType": "fire",
//     "max": 5
// }
//
// Механика:
//   1. beforePrepareData пушит {resistanceType, max, predicate} в actor.synthetics.ignoredResistances.
//   2. preCreateChatMessage (для сообщений с flags.pf2e.context.type === "damage-roll")
//      читает ignoredResistances у speaker-актёра, фильтрует по предикату и инжектит
//      в каждый сериализованный roll.options.bypass.resistance.partialIgnore.
//   3. applyDamage (monkey-patch) временно уменьшает value у target'ских Resistance
//      на partialIgnore.max до вызова applyIWR, потом восстанавливает.

import {
    ActorPF2e,
    getRuleElementCls,
    ModelPropsFromRESchema,
    RuleElement,
    RuleElementSchema,
} from "foundry-helpers";
import { MODULE_ID } from "../constants";

// ─────────────────────────────────────────────────────────────
// Shape синтетики
// ─────────────────────────────────────────────────────────────

export interface MythicIgnoredResistanceEntry {
    resistanceType: string;
    max: number;
    /** RawPredicate statements (уже resolved через resolveInjectedProperties) либо null */
    predicate: any[] | null;
    /** UUID item-носителя — для отладки */
    source: string;
}

// ─────────────────────────────────────────────────────────────
// Schema
// ─────────────────────────────────────────────────────────────

type IgnoreResistanceSchema = RuleElementSchema & {
    resistanceType: foundry.data.fields.StringField<
        string,
        string,
        true,
        false,
        false
    >;
    max: foundry.data.fields.NumberField<number, number, true, false, false>;
};

// ─────────────────────────────────────────────────────────────
// RuleElement
// ─────────────────────────────────────────────────────────────

function createIgnoreResistanceRuleElement() {
    class IgnoreResistanceRuleElement extends getRuleElementCls()<IgnoreResistanceSchema> {
        static override defineSchema(): IgnoreResistanceSchema {
            const fields = foundry.data.fields;
            return {
                ...super.defineSchema(),
                resistanceType: new fields.StringField({
                    required: true,
                    nullable: false,
                    blank: false,
                    initial: undefined,
                }),
                max: new fields.NumberField({
                    required: true,
                    nullable: false,
                    min: 0,
                    initial: undefined,
                }),
            } as unknown as IgnoreResistanceSchema;
        }

        override beforePrepareData(): void {
            if (this.invalid) return;

            const actor = this.actor;
            if (!actor) return;

            const resistanceType = this.resistanceType;
            if (typeof resistanceType !== "string" || resistanceType.length === 0) {
                console.warn(
                    `${MODULE_ID} | IgnoreResistance: missing resistanceType on "${this.item.name}"`,
                );
                return;
            }

            const max = Number(this.max);
            if (!Number.isFinite(max) || max <= 0) {
                console.warn(
                    `${MODULE_ID} | IgnoreResistance: invalid max (${this.max}) on "${this.item.name}"`,
                );
                return;
            }

            // Опциональный predicate: resolve injectables сразу, чтобы хук
            // не нуждался в this (у RE-инстанса его уже не будет в момент теста).
            let predicate: any[] | null = null;
            try {
                const base = (this as any).predicate;
                if (base?.length > 0) {
                    const raw = base.toObject ? base.toObject() : fu.deepClone([...base]);
                    const resolved = this.resolveInjectedProperties(raw);
                    predicate = Array.isArray(resolved)
                        ? (resolved as any[])
                        : [...(resolved as any[])];
                }
            } catch {
                predicate = null;
            }

            const synthetics = actor.synthetics as any;
            (synthetics.ignoredResistances ??= []).push({
                resistanceType,
                max,
                predicate,
                source: this.item.uuid,
            } satisfies MythicIgnoredResistanceEntry);
        }
    }

    interface IgnoreResistanceRuleElement
        extends RuleElement<IgnoreResistanceSchema>,
            ModelPropsFromRESchema<IgnoreResistanceSchema> {
        get actor(): ActorPF2e;
    }

    return IgnoreResistanceRuleElement;
}

// ─────────────────────────────────────────────────────────────
// Регистрация
// ─────────────────────────────────────────────────────────────

Hooks.once("init", () => {
    const custom = (game.pf2e as any)?.RuleElements?.custom;
    if (!custom) {
        console.warn(
            `${MODULE_ID} | game.pf2e.RuleElements.custom is not available.`,
        );
        return;
    }

    custom.IgnoreResistance = createIgnoreResistanceRuleElement();
    console.log(`${MODULE_ID} | IgnoreResistance RE registered.`);
});

// ─────────────────────────────────────────────────────────────
// Инжект bypass в damage roll message
// ─────────────────────────────────────────────────────────────

Hooks.on("preCreateChatMessage", (message: any) => {
    // Только PF2e-шные damage-роллы. Флаг context.type ставится системой
    // до создания сообщения — дёшево и без парсинга rolls.
    if (message?.flags?.pf2e?.context?.type !== "damage-roll") return;

    const actor = message.actor ?? message.speakerActor;
    if (!actor) return;

    const ignored = (actor.synthetics as any)?.ignoredResistances as
        | MythicIgnoredResistanceEntry[]
        | undefined;
    if (!Array.isArray(ignored) || ignored.length === 0) return;

    // Roll options для предиката — они уже лежат в context.options.
    const rawOptions = message?.flags?.pf2e?.context?.options;
    const rollOptions = new Set<string>(
        Array.isArray(rawOptions) ? rawOptions : [],
    );

    // Фильтруем по предикату.
    const applicable: MythicIgnoredResistanceEntry[] = [];
    for (const entry of ignored) {
        if (!entry.predicate || entry.predicate.length === 0) {
            applicable.push(entry);
            continue;
        }
        const PredicateCls = (game.pf2e as any)?.Predicate;
        if (typeof PredicateCls !== "function") {
            // Не можем проверить — консервативно пропускаем.
            continue;
        }
        try {
            if (new PredicateCls(entry.predicate).test(rollOptions)) {
                applicable.push(entry);
            }
        } catch (err) {
            console.warn(`${MODULE_ID} | IgnoreResistance: predicate test failed`, err);
        }
    }
    if (applicable.length === 0) return;

    // _source.rolls — string[] (JSON-сериализованные Roll). См. writeSourceRolls в utils.ts.
    const srcRolls: unknown = message?._source?.rolls;
    if (!Array.isArray(srcRolls)) return;

    let changed = false;
    const updated = srcRolls.map((json: unknown) => {
        if (typeof json !== "string") return json;
        try {
            const data = JSON.parse(json);
            data.options ??= {};
            data.options.bypass ??= {};
            data.options.bypass.resistance ??= {};
            data.options.bypass.resistance.partialIgnore ??= [];

            for (const entry of applicable) {
                const exists = data.options.bypass.resistance.partialIgnore.some(
                    (pi: any) => pi?.type === entry.resistanceType,
                );
                if (exists) continue;
                data.options.bypass.resistance.partialIgnore.push({
                    type: entry.resistanceType,
                    max: entry.max,
                });
                changed = true;
            }
            return JSON.stringify(data);
        } catch {
            return json;
        }
    });

    if (!changed) return;

    message.updateSource({ rolls: updated });
    // Сбрасываем кэш Roll-инстансов, если он был прогрет (isDamageRoll / actor геттеры).
    delete (message as any)._rolls;
});

// ─────────────────────────────────────────────────────────────
// Частичный bypass: monkey-patch applyDamage
// ─────────────────────────────────────────────────────────────

Hooks.once("ready", () => {
    const ActorCls = CONFIG.Actor.documentClass as any;
    const ActorProto = ActorCls?.prototype;
    if (!ActorProto) return;

    const original = ActorProto.applyDamage;
    if (typeof original !== "function" || original.__mythicPatched) return;

    ActorProto.applyDamage = function patchedApplyDamage(this: any, params: any) {
        const roll = params?.damage;
        const partialIgnores = roll?.options?.bypass?.resistance?.partialIgnore;

        if (!Array.isArray(partialIgnores) || partialIgnores.length === 0) {
            return original.call(this, params);
        }

        // Это target-актор (applyDamage вызывается на цели), у него attributes.resistances.
        const resistances = this?.attributes?.resistances;
        if (!Array.isArray(resistances) || resistances.length === 0) {
            return original.call(this, params);
        }

        const origValues: number[] = resistances.map((r: any) =>
            typeof r?.value === "number" ? r.value : NaN,
        );

        for (const r of resistances) {
            if (!r || typeof r.value !== "number") continue;
            const pi = partialIgnores.find((p: any) => p?.type === r.type);
            if (pi && typeof pi.max === "number" && pi.max > 0) {
                r.value = Math.max(0, r.value - pi.max);
            }
        }

        try {
            return original.call(this, params);
        } finally {
            resistances.forEach((r: any, i: number) => {
                if (typeof origValues[i] === "number" && !Number.isNaN(origValues[i])) {
                    r.value = origValues[i];
                }
            });
        }
    };
    ActorProto.applyDamage.__mythicPatched = true;
    console.log(
        `${MODULE_ID} | IgnoreResistance: applyDamage patched for partial bypass.`,
    );
});