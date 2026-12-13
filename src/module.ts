// src/module.ts
import { localize } from "foundry-helpers";
import { MODULE_ID } from "./constants";

export const MODULE = {
    id: MODULE_ID,
    isDebug: false,
    debug: {
        minD20: false,
        toolbelt: false,
    },
};

export const M = localize.sub(MODULE_ID);