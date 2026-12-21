/**
 * The Pin control (docs/plan.md D90, D130; the toolbar's `diff`): the toggle that pins an output's
 * result, to compare later ones with it. Without an output, the first one; a part's name pins its
 * output, a group's each of its outputs (D174). It loads when a toolbar or a
 * `<paidia-control name="diff">` first names it; the press loads the `diff` feature.
 */
import { named } from "./builtin.ts";
import type { Control, ControlSnapshot } from "./control.ts";

const outputs = (s: ControlSnapshot): readonly string[] =>
  named(s) ?? (s.language?.outputs ?? []).slice(0, 1).map((o) => o.id);

const isPinned = (s: ControlSnapshot): boolean =>
  outputs(s).every((id) => s.pinned?.includes(id) === true);

export const pin: Control = {
  name: "diff",
  messages: ["pin"],
  state(s, t) {
    if (outputs(s).length === 0) return { label: "", hidden: true };
    return { label: t("pin"), pressed: isPinned(s) };
  },
  async press(pg, _event, s) {
    if (outputs(s).length === 0) return;
    const { pin } = await pg.feature("diff");
    for (const output of outputs(s)) pin(output, !isPinned(s));
  },
};
