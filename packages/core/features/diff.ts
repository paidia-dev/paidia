/**
 * The `diff` feature (docs/plan.md D90, D117): a line diff of two outputs and the output a
 * reader pinned to compare against. A pane with `compare`, the `diff` control and `diff()` load
 * it with their first use; a page that compares nothing never downloads it, nor the line diff.
 */
import { itemsToText } from "../../protocol/items-text.ts";
import { type LineDiff, diffText } from "../diff.ts";
import { coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import type { DiffKeys, OutputSnapshot } from "../model/types.ts";

/** What `feature("diff")` gives, and the facade's `diff()` and `pin()` call. */
export interface DiffApi {
  /** The lines of output `a` against `b`: an output's id, or a snapshot of one (what `pinned` holds). */
  diff(a: string | OutputSnapshot, b: string | OutputSnapshot): LineDiff;
  /** Holds the output's items as they are now, to compare against later; `false` lets them go. */
  pin(output: string, pinned?: boolean): void;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    diff: DiffApi;
  }
}

export const diff = coreFeature({
  name: "diff",
  install: (host: FeatureHost): DiffApi => {
    const model = host.model;
    const slice = host.slice<DiffKeys>({ pinned: {} });
    const textOf = (output: string | OutputSnapshot): string =>
      itemsToText((typeof output === "string" ? model.output(output) : output).items);
    return {
      diff: (a, b) => diffText(textOf(a), textOf(b)),
      pin(output, pinned = true) {
        const rest = Object.entries(slice.get().pinned).filter(([id]) => id !== output);
        slice.set({
          pinned: Object.fromEntries(pinned ? [...rest, [output, model.output(output)]] : rest),
        });
      },
    };
  },
});
