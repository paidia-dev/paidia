/**
 * Where the engine's code comes from (docs/plan.md D141): one chunk, `./start.ts`, loaded at the
 * first admitted start (`./handle.ts`) and, on the reader's way to a control that starts the
 * workers, a little before (`prepareEngine`). Eager, and holding no code of the engine.
 */

/** The engine's chunk: its loader's guard checks it as any lazy chunk (D88). */
export const ENGINE_CODE = Object.freeze({ load: () => import("./start.ts") });

/**
 * Fetches the engine's code, and nothing else: no package file, frame document or socket. The
 * pointer or the focus came to a control whose press starts the workers. A failure is the start's
 * to report, which loads it again.
 */
export function prepareEngine(): void {
  ENGINE_CODE.load().catch(() => {});
}
