/**
 * The page's own `argv` (docs/plan.md D91): the element's `argv` attribute, a fence's `argv`, a
 * block's `data-pg-argv`. A run of an output that takes `argv` sends it split into arguments. The
 * facade loads it for a playground that has `argv` and no `inputs`: with `inputs` the `input`
 * feature holds it as the arguments field's first text. Never from a share link or the store.
 */
import { splitArgv } from "../argv.ts";
import { builtin } from "../model/internals.ts";

/** What `loadFeature("argv")` gives: nothing, it only supplies the page's `argv` to each run. */
export type ArgvApi = Record<never, never>;

declare module "../model/feature.ts" {
  interface FeatureApis {
    argv: ArgvApi;
  }
}

export const argv = /* @__PURE__ */ builtin<ArgvApi>("argv", (host) => {
  const words = splitArgv(host.core.options.argv ?? "");
  host.core.engine({
    inputs: (_output, given) => (given.argv === undefined ? { ...given, argv: words } : given),
  });
  return {};
});
