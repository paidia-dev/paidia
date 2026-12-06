/**
 * The `degradations` feature (docs/plan.md D94): when this browser runs a fallback variant that
 * lacks features the package's first variant declares (`variants[].features`: `input`, say),
 * the snapshot says which, once, and the output's pane says it in words, below the code. The
 * model loads it only for a playground whose chosen variant lacks something (D107): a page in a
 * browser that runs the package's first variant fetches nothing for it.
 */
import { lackedFeatures } from "../../protocol/roles.ts";
import { builtin } from "../model/internals.ts";
import type { DegradationsKeys } from "../model/types.ts";

/** Nothing to call: the feature fills a key of the snapshot. */
export type DegradationsApi = Record<never, never>;

declare module "../model/feature.ts" {
  interface FeatureApis {
    degradations: DegradationsApi;
  }
}

export const degradations = /* @__PURE__ */ builtin<DegradationsApi>("degradations", (host) => {
  const core = host.core;
  const slice = host.slice<DegradationsKeys>({ degraded: [] });
  const read = (): void => {
    const conn = core.connection();
    const lacks = conn ? lackedFeatures(conn.manifest, conn.download.variant) : [];
    const now = slice.get().degraded;
    if (lacks.length !== now.length || lacks.some((f, i) => f !== now[i])) {
      slice.set({ degraded: lacks });
      core.touched();
    }
  };
  core.engine({
    connect: async () => {
      read();
    },
  });
  read();
  return {};
});
