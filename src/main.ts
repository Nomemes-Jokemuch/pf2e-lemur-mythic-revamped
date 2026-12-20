// src/main.ts
import { MODULE } from "./module";
import { MODULE_ID } from "./constants";

(globalThis as any).__pf2eLemurMythicDebug = MODULE.debug;

// ─────────────────────────────────────────────────────────────
// Side-effect imports
// ─────────────────────────────────────────────────────────────

import "./rule_element/mythic-proficiency-re";
import "./rule_element/mythic-proficiency-visual";
import "./rule_element/mythic-icon-re";
import "./rule_element/mythic-icon-visual";
import "./features/spellshape-empowerment";
import "./rolls/check-adjustments";
import "./rolls/context-menu";
import "./rolls/precreate-check";
import "./rolls/render-indicators";
import "./rolls/check-dialog";
import "./rolls/toolbelt";
import "./rolls/toolbelt-save";
import "./rolls/mythic-reroll";
import "./features/proficiency";
import "./features/effects";
import "./features/lore";
import "./features/dailies";
import "./settings";

console.log(`${MODULE_ID} | Module loaded.`);