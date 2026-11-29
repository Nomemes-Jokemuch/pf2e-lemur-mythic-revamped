import { MODULE_ID } from "../constants";

type EffectHandlerFn = (
    actor: CharacterPF2e,
    item: ItemPF2e,
) => void | Promise<void>;

interface EffectHandler {
    slug: string;
    handler: EffectHandlerFn;
}

// ─────────────────────────────────────────────────────────────
// Реестр обработчиков эффектов
// ─────────────────────────────────────────────────────────────

const EFFECT_HANDLERS: EffectHandler[] = [];

export function registerMythicEffectHandler(
    slug: string,
    handler: EffectHandlerFn,
): void {
    EFFECT_HANDLERS.push({ slug, handler });
}

// ─────────────────────────────────────────────────────────────
// Хук: создание встроенного предмета на акторе
// ─────────────────────────────────────────────────────────────

Hooks.on("createItem", async (item, _options, _userId) => {
    const actor = item.parent;
    if (!actor) return;
    if (item.type !== "effect") return;
    if (actor.type !== "character") return;

    // В PF2e у эффектов slug может лежать в двух местах — приводим тип аккуратно.
    const slug =
        (item as { slug?: string }).slug ??
        (item.system as { slug?: string } | undefined)?.slug ??
        null;
    if (!slug) return;

    const entry = EFFECT_HANDLERS.find((h) => h.slug === slug);
    if (!entry) return;

    try {
        await entry.handler(actor as CharacterPF2e, item as ItemPF2e);
    } catch (err) {
        console.error(
            `${MODULE_ID} | Mythic feature handler failed for "${slug}":`,
            err,
        );
        ui.notifications.error(
            `Mythic feature failed for effect "${slug}". See console for details.`,
        );
    }
});