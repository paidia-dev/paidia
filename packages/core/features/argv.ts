/**
 * The page's own `argv` (docs/plan.md D91): the element's `argv` attribute, a fence's `argv`, a
 * block's `data-pg-argv`. A run of an output that takes `argv` sends it split into arguments, as
 * the option is when the run starts. The table loads it for a playground that has `argv` and no
 * `inputs`: with `inputs` the `input` feature holds it as the arguments field's first text. Never
 * from a share link or the store.
 */
import { splitArgv } from "../argv.ts";
import { coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";

/** What `feature("argv")` gives: nothing, it only supplies the page's `argv` to each run. */
export type ArgvApi = Record<never, never>;

declare module "../model/feature.ts" {
  interface FeatureApis {
    argv: ArgvApi;
  }
}

export const argv = coreFeature({
  name: "argv",
  install: (host: FeatureHost): ArgvApi => {
    host.run.inputs((_output, given) => {
      const options = host.options();
      // The call's own arguments win, and with `inputs` the field holds the page's.
      if (given.argv !== undefined || options.inputs) return given;
      return { ...given, argv: splitArgv(options.argv ?? "") };
    });
    return {};
  },
});
