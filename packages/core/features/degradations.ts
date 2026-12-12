/**
 * The `degradations` feature (docs/plan.md D94): when this browser runs a fallback variant that
 * lacks features the package's first variant declares (`variants[].features`: `input`, say),
 * the snapshot says which, once, and the output's pane says it in words, below the code. The
 * model loads it only for a playground on a fallback variant (D107, D130): a page in a browser
 * that runs the package's first variant fetches nothing for it, and the check of what the
 * fallback lacks is the feature's, not the model's.
 */
import type { Manifest } from "../../protocol/index.ts";
import { variantsAt } from "../../protocol/roles.ts";
import { builtin } from "../model/internals.ts";
import type { DegradationsKeys } from "../model/types.ts";

/**
 * The host features (`variants[].features`, D84) the package's first variants declare that the
 * variants at `index` lack: what a reader whose browser runs a fallback does without (D94).
 * Empty at the first variant (it lacks nothing of itself), and for a package whose variants
 * declare the same features.
 */
export function lackedFeatures(manifest: Pick<Manifest, "workers">, index: number): string[] {
  const chosen = variantsAt(manifest, index);
  return [
    ...new Set(
      manifest.workers.flatMap((w, i) =>
        (w.variants[0]?.features ?? []).filter((f) => !chosen[i]?.features?.includes(f)),
      ),
    ),
  ];
}

/** Nothing to call: the feature fills a key of the snapshot. */
export type DegradationsApi = Record<never, never>;

declare module "../model/feature.ts" {
  interface FeatureApis {
    degradations: DegradationsApi;
  }
}

export const degradations = builtin<DegradationsApi>("degradations", (host) => {
  const core = host.core;
  const slice = host.slice<DegradationsKeys>({ degraded: [] });
  const read = (): void => {
    const conn = core.connection();
    const lacks = conn ? lackedFeatures(conn.package.manifest, conn.package.download.variant) : [];
    const now = slice.get().degraded;
    if (lacks.length !== now.length || lacks.some((f, i) => f !== now[i])) {
      slice.set({ degraded: lacks });
      core.touched();
    }
  };
  // Said once the engine is ready, not when the connection is made: the table loads the feature
  // as soon as the placement is known, and the reader hears of it when the code runs.
  core.engine({
    connect: async () => {
      read();
    },
  });
  if (core.connection()?.state.kind === "ready") read();
  return {};
});
