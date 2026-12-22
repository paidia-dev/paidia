/**
 * Where the engine's code comes from (docs/plan.md D141): one chunk, `./start.ts`, loaded at the
 * first admitted start (`./handle.ts`) and, on the reader's way to a control that starts the
 * workers, a little before (`prepareEngine`). What makes a package ready ahead of the reader (D175)
 * is a chunk of its own, for a page that asks for it. Eager, and holding no code of either.
 */

/** The engine's chunk: its loader's guard checks it as any lazy chunk (D88). */
export const ENGINE_CODE = Object.freeze({ load: () => import("./start.ts") });

/** The chunk of what the page makes ready ahead of a start (D175). */
export const AHEAD_CODE = Object.freeze({ load: () => import("./early.ts") });

/**
 * Fetches the engine's code, and nothing else: no package file, frame document or socket. The
 * pointer or the focus came to a control whose press starts the workers. A failure is the start's
 * to report, which loads it again.
 */
export function prepareEngine(): void {
  ENGINE_CODE.load().catch(() => {});
}
