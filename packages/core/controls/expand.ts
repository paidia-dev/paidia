/**
 * The Expand control (docs/plan.md D173): the playground fills the window, and goes back. The
 * way to do it is the view's (`Expansion`), so the toolbar's button, a `<paidia-control>` and
 * `command="--expand"` press the same thing, and the control is not there where no view offers it
 * (a model on its own, `chrome="none"`, a browser without popovers). Its two labels say what a
 * press does next; it is no `aria-pressed` toggle, whose label would have to stay. Filling the window
 * takes the reader's press (`isReaderPress`), as Copy and Download do; leaving it takes none. A press
 * that began before the window was filled or left does nothing: the other label was read.
 */
import { isReaderPress, pressBegan } from "../../kernel/index.ts";
import { type Control, expansionOf } from "./control.ts";

export const expand: Control = {
  name: "expand",
  messages: ["expand", "expandLeave"],
  state: (s, t) =>
    s.expanded === undefined || s.output !== undefined
      ? { label: "", hidden: true }
      : { label: t(s.expanded ? "expandLeave" : "expand") },
  async press(pg, event) {
    const view = expansionOf(pg);
    if (!view || (pressBegan(event) ?? Number.POSITIVE_INFINITY) < view.since) return;
    if (view.expanded || isReaderPress(event)) await view.toggle();
  },
};
