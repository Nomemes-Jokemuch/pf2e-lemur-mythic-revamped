import { MODULE_ID } from "../constants";
import {
    buildPlainMythicLoreData,
    normalizeLoreName,
    slugifyLoreName,
} from "./proficiency";
import { registerMythicEffectHandler } from "./effects";

interface LoreDialogResult {
    loreName?: string;
}

async function promptLoreName(
    actor: CharacterPF2e,
    title: string,
): Promise<string | null> {
    try {
        const fd = (await (foundry.applications.api.DialogV2 as any).input({
            window: { title: `${title} — ${actor.name}` },
            content: `
                <p style="margin-bottom:8px;">
                    Enter the base name of the Lore (without the "Lore" suffix).
                </p>
                <input name="loreName"
                    type="text"
                    placeholder="e.g. Undead"
                    autofocus
                    style="width:100%;">
            `,
            ok: {
                label: "Create Lore",
                icon: "fa-solid fa-floppy-disk",
            },
        })) as LoreDialogResult | null;

        if (!fd) return null;

        const raw = String(fd.loreName ?? "").trim();
        if (!raw) {
            ui.notifications.warn(`${title}: lore name cannot be empty.`);
            return null;
        }
        return raw;
    } catch (err) {
        console.warn(`${MODULE_ID} | ${title} dialog failed:`, err);
        return null;
    }
}

// ─────────────────────────────────────────────────────────────
// Фабрика обработчиков Mythic Lore
// ─────────────────────────────────────────────────────────────

interface MythicLoreHandlerConfig {
    /** Полное имя эффекта для переименования после настройки. */
    effectName: string;
    /** Заголовок диалога (обычно то же, что effectName без префикса). */
    dialogTitle: string;
}

function makeMythicLoreHandler(cfg: MythicLoreHandlerConfig) {
    return async function handleMythicLore(
        actor: CharacterPF2e,
        item: ItemPF2e,
    ): Promise<void> {
        const effect = item as any;

        if (effect.getFlag?.(MODULE_ID, "mythicLoreId")) return;

        const input = await promptLoreName(actor, cfg.dialogTitle);
        if (!input) return;

        const loreName = normalizeLoreName(input);
        const loreSlug = slugifyLoreName(loreName);

        const existing = actor.items.find(
            (i) =>
                i.type === "lore" &&
                i.name.toLowerCase() === loreName.toLowerCase(),
        );
        if (existing) {
            ui.notifications.warn(
                `${cfg.dialogTitle}: "${loreName}" already exists on ${actor.name}.`,
            );
            return;
        }

        const loreData = buildPlainMythicLoreData(loreName);
        const [loreDoc] = await actor.createEmbeddedDocuments("Item", [
            loreData as any,
        ]);
        if (!loreDoc) {
            ui.notifications.error(
                `${cfg.dialogTitle}: failed to create lore item.`,
            );
            return;
        }

        const rules = Array.isArray(effect.system?.rules)
            ? [...effect.system.rules]
            : [];
        rules.push({ key: "MythicProficiency", selector: loreSlug });

        await effect.update({
            name: `${cfg.effectName} (${loreName})`,
            "system.slug": item.system?.slug ?? undefined, // сохраняем исходный slug
            "system.rules": rules,
            [`flags.${MODULE_ID}.mythicLoreId`]: loreDoc.id,
            [`flags.${MODULE_ID}.mythicLoreSlug`]: loreSlug,
        });

        ui.notifications.info(
            `${cfg.dialogTitle}: "${loreName}" created for ${actor.name} (MYTHIC proficiency).`,
        );
    };
}

// ─────────────────────────────────────────────────────────────
// Регистрация
// ─────────────────────────────────────────────────────────────

registerMythicEffectHandler(
    "mr-effect-mythic-lore",
    makeMythicLoreHandler({
        effectName: "[MR] Effect: Mythic Lore",
        dialogTitle: "Mythic Lore",
    }),
);

registerMythicEffectHandler(
    "mr-effect-weve-met-before",
    makeMythicLoreHandler({
        effectName: "[MR] Effect: We've Met Before",
        dialogTitle: "We've Met Before",
    }),
);


Hooks.on("deleteItem", async (item: ItemPF2e, _options, _userId) => {
    if (item.type !== "effect") return;

    const loreId = (item as any).getFlag?.(
        MODULE_ID,
        "mythicLoreId",
    ) as string | undefined;
    if (!loreId) return;

    const actor = item.parent;
    if (!actor) return;

    // Актёр сам удаляется — не мешаем каскадному удалению.
    if (!game.actors.has(actor.id)) return;

    const lore = actor.items.get(loreId);
    if (!lore) return;

    try {
        await lore.delete();
    } catch (err) {
        console.warn(
            `${MODULE_ID} | Failed to delete mythic lore "${loreId}":`,
            err,
        );
    }
});
