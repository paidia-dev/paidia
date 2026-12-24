/**
 * The page's own `argv` and `stdin` (docs/plan.md D91, D152): the element's `argv` attribute, a
 * fence's `argv`, a block's `data-pg-argv`; a part fence's `<template data-stdin>`, a script's
 * `stdin` option. A run of an output that takes `argv` sends it split into arguments, and one that
 * takes `stdin` the text, as the options are when the run starts. The table loads it for a
 * playground that has either and no `inputs`: with `inputs` the `input` feature holds them as the
 * fields' texts, and sends them. Never from a share link or the store.
 */
import { splitArgv } from "../argv.ts";
import { coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";

/** What `feature("argv")` gives: nothing, it only supplies the page's `argv` and `stdin` to each run. */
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
      // The fields hold the page's values, and what the reader typed over them.
      if (host.model.installed("input")) return given;
      const options = host.options();
      // The call's own values win.
      return {
        ...given,
        ...(given.argv === undefined ? { argv: splitArgv(options.argv ?? "") } : {}),
        ...(given.stdin === undefined && options.stdin ? { stdin: options.stdin } : {}),
      };
    });
    return {};
  },
});
