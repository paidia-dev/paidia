/**
 * The Undo and Redo controls (docs/plan.md D171, D130): the editor's own steps, for a reader without
 * its keys. They load when a toolbar, a `<paidia-control>` or a command first names one.
 *
 * They are there from the first paint on the rungs that are CodeMirror, and cannot be pressed until
 * there is a step to take. On `none` and `plain`, and with a site's editor that says nothing of its
 * history, they are not there: the browser gives a page no way to move its text field's.
 */
import type { Control } from "./control.ts";

function step(name: "undo" | "redo"): Control {
  return {
    name,
    messages: [name],
    state(s, t) {
      const none = s.editorRung === "none" || s.editorRung === "plain";
      if (none || (s.state.editor === "ready" && !s.history)) return { label: "", hidden: true };
      return { label: t(name), disabled: s.readOnly || s.history?.[name] !== true };
    },
    press(pg) {
      pg[name]();
    },
  };
}

export const undo = step("undo");
export const redo = step("redo");
