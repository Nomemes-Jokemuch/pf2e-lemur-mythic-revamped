import {
    MODULE_ID,
    SETTING_BG_COLOR,
    SETTING_FG_COLOR,
    DEFAULT_BG_COLOR,
    DEFAULT_FG_COLOR,
} from "./constants";
import { rootOf } from "./utils";

/**
 * Принимает любую CSS-совместимую строку (#abc, #aabbcc, red, rgb(...), hsl(...))
 * и возвращает нормализованное значение через Foundry Color, либо fallback.
 */

function normalizeColor(input: unknown, fallback: string): string {
    if (typeof input !== "string" || !input.trim()) return fallback;
    try {
        const color = foundry.utils.Color.from(input.trim()) as any;
        const css = color?.css ?? color?.toString?.();
        return typeof css === "string" && css ? css : fallback;
    } catch {
        return fallback;
    }
}
function applyThemeColors(): void {
    const rawBg = game.settings.get(MODULE_ID, SETTING_BG_COLOR);
    const rawFg = game.settings.get(MODULE_ID, SETTING_FG_COLOR);

    const bg = normalizeColor(rawBg, DEFAULT_BG_COLOR);
    const fg = normalizeColor(rawFg, DEFAULT_FG_COLOR);

    const root = document.documentElement;
    root.style.setProperty("--mythic-bg", bg);
    root.style.setProperty("--mythic-fg", fg);
}

Hooks.once("init", () => {
    game.settings.register(MODULE_ID, SETTING_BG_COLOR, {
        name: game.i18n.localize(
            "MythicRevamped.Settings.BackgroundColor.Name",
        ),
        scope: "world",
        config: true,
        type: String,
        default: DEFAULT_BG_COLOR,
        onChange: () => applyThemeColors(),
    });

    game.settings.register(MODULE_ID, SETTING_FG_COLOR, {
        name: game.i18n.localize(
            "MythicRevamped.Settings.ForegroundColor.Name",
        ),
        scope: "world",
        config: true,
        type: String,
        default: DEFAULT_FG_COLOR,
        onChange: () => applyThemeColors(),
    });
});

Hooks.once("ready", () => {
    applyThemeColors();
});

/**
 * Добавляет индивидуальную кнопку сброса рядом с каждым цветовым полем
 * в Settings → Module Settings → PF2e Lemur's Mythic Revamped.
 * Видна только ГМу (scope: "world" и так скрыт от игроков, но страхуемся).
 */
Hooks.on("renderSettingsConfig", (_app, html) => {
    if (!game.user.isGM) return;

    const root = rootOf(html);

    const entries: Array<[string, string]> = [
        [SETTING_BG_COLOR, DEFAULT_BG_COLOR],
        [SETTING_FG_COLOR, DEFAULT_FG_COLOR],
    ];

    for (const [key, defaultColor] of entries) {
        const input = root.querySelector<HTMLInputElement>(
            `[name="${MODULE_ID}.${key}"]`,
        );
        if (!input) continue;
        if (input.parentElement?.querySelector(".mythic-reset-color")) continue;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mythic-reset-color";
        btn.innerHTML = `<i class="fa-solid fa-rotate-left"></i>`;
        btn.title = game.i18n.localize("MythicRevamped.Settings.Reset");
        btn.setAttribute("aria-label", btn.title);

        btn.addEventListener("click", async (event) => {
            event.preventDefault();
            event.stopPropagation();

            await game.settings.set(MODULE_ID, key, defaultColor);
            input.value = defaultColor;
        });

        input.insertAdjacentElement("afterend", btn);
    }
});

