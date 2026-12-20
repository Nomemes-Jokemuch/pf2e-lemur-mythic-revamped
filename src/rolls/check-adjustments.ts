import { MODULE_ID } from "../constants";

Hooks.once("ready", () => {
    const libWrapper = (globalThis as any).libWrapper;
    if (!libWrapper) return;

    try {
        libWrapper.register(
            MODULE_ID,
            "game.pf2e.Check.roll",
            function (this: any, wrapped: any, check: any, context: any = {}, ...rest: any[]) {
                if (Array.isArray(context?.dosAdjustments) && context.dosAdjustments.length > 0) {
                    context.__mrDosAdjustments = context.dosAdjustments.map((a: any) => ({
                        adjustments: a.adjustments,
                        predicate: typeof a.predicate?.toObject === "function"
                            ? a.predicate.toObject()
                            : (a.predicate ?? null),
                        options: a.options instanceof Set ? [...a.options] : (a.options ?? null),
                    }));
                }
                return wrapped.call(this, check, context, ...rest);
            },
            "WRAPPER",
        );
    } catch (err) {
        console.warn(`${MODULE_ID} | Failed to wrap Check.roll:`, err);
    }
});