/**
 * The `diff` feature (docs/plan.md D90, D117): a line diff of two outputs and the output a
 * reader pinned to compare against. A pane with `compare`, the `diff` control and `diff()` load
 * it with their first use; a page that compares nothing never downloads it, nor the line diff.
 */
import { itemsToText } from "../../protocol/items.ts";
import { type LineDiff, diffText } from "../diff.ts";
import { builtin } from "../model/internals.ts";
import type { DiffKeys, OutputSnapshot } from "../model/types.ts";
import type { Control } from "../controls/control.ts";

/** What `loadFeature("diff")` gives, and the facade's `diff()` and `pin()` call. */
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

export const diff = /* @__PURE__ */ builtin<DiffApi>("diff", (host) => {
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
});

/**
 * The Pin control (the toolbar's `diff`): the toggle that pins an output's result, to compare later
 * ones with it. Without an output, the first one. It loads with the feature: the press needs it.
 */
export const pinControl: Control = {
  name: "diff",
  messages: ["pin"],
  state(s, t) {
    const output = s.output ?? s.language?.outputs[0]?.id;
    if (output === undefined) return { label: "", hidden: true };
    return { label: t("pin"), pressed: s.pinned?.includes(output) === true };
  },
  async press(pg, _event, s) {
    const output = s.output ?? s.language?.outputs[0]?.id;
    if (output !== undefined) await pg.pin(output, s.pinned?.includes(output) !== true);
  },
};

export const controls = { diff: pinControl };
