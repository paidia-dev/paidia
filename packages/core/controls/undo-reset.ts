/**
 * The Undo reset control (docs/plan.md D171, D130): takes the last Reset back. It is there while
 * there is one to take back (`snapshot.canUndoReset`), and a Reset the framework draws gives it its
 * place for that time (`../../view/controls.ts`). It loads when it is first needed.
 */
import type { Control } from "./control.ts";

export const undoReset: Control = {
  name: "undo-reset",
  messages: ["undoReset"],
  state: (s, t) => (s.canUndoReset ? { label: t("undoReset") } : { label: "", hidden: true }),
  async press(pg, event) {
    // The second click of a double click on Reset, whose place this takes at the first.
    if (event && (event as UIEvent).detail > 1) return;
    await pg.undoReset();
  },
};
