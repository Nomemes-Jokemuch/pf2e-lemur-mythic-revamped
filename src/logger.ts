import { MODULE } from "./module";

export function logMinD20(message: string, data?: unknown): void {
    if (!MODULE.debug.minD20) return;
    console.info(message, data);
}