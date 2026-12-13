import { MODULE } from "./module";

//globalThis.__pf2eLemurMythicDebug.minD20 = true;

export function logMinD20(message: string, data?: unknown): void {
    if (!MODULE.debug.minD20) return;
    console.info(message, data);
}

export function logToolbelt(message: string, data?: unknown): void {
    if (!MODULE.debug.toolbelt) return;
    console.info(message, data);
}