/**
 * The Pin control (docs/plan.md D90, D130; the toolbar's `diff`): the toggle that pins an output's
 * result, to compare later ones with it. Without an output, the first one. It loads when a toolbar
 * or a `<paidia-control name="diff">` first names it; the press loads the `diff` feature.
 */
import type { Control } from "./control.ts";

export const pin: Control = {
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

export const controls = { diff: pin };
