/**
 * The `degradations` feature (docs/plan.md D94): when this browser runs a fallback variant that
 * lacks features the package's first variant declares (`variants[].features`: `input`, say),
 * the snapshot says which, once, and the output's pane says it in words, below the code. The
 * table loads it only for a playground whose variant lacks one (`lackedFeatures`, D107, D130): a
 * page in a browser that runs the package's first variant, or a fallback that lacks nothing,
 * fetches nothing for it.
 */
import { coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import type { DegradationsKeys } from "../model/types.ts";
import { lackedFeatures } from "./table.ts";

/** Nothing to call: the feature fills a key of the snapshot. */
export type DegradationsApi = Record<never, never>;

declare module "../model/feature.ts" {
  interface FeatureApis {
    degradations: DegradationsApi;
  }
}

export const degradations = coreFeature({
  name: "degradations",
  install: (host: FeatureHost): DegradationsApi => {
    const slice = host.slice<DegradationsKeys>({ degraded: [] });
    const read = (): void => {
      const pkg = host.package();
      const lacks = pkg ? lackedFeatures(pkg.manifest, pkg.variant) : [];
      const now = slice.get().degraded;
      if (lacks.length !== now.length || lacks.some((f, i) => f !== now[i]))
        slice.set({ degraded: lacks });
    };
    // Said once the engine is ready, not when the connection is made: the table loads the feature
    // as soon as the placement is known, and the reader hears of it when the code runs.
    host.engine.onReady(read);
    if (host.model.state.engine === "ready") read();
    return {};
  },
});
