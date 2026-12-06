/**
 * The one small panel the editor shows at the cursor for a request that asks the reader
 * something (docs/plan.md D94): the box for a rename's new name, the lists of references and
 * of code actions. The field is here, in the `full` rung's chunk; what fills a panel is the lazy
 * `refactor.ts`, loaded by the first key or control press that needs it. A panel is a CodeMirror
 * tooltip: it closes with Escape, when the text or the selection changes, and gives the focus
 * back to the editor.
 */
import { StateEffect, StateField } from "@codemirror/state";
import { type EditorView, type Tooltip, showTooltip } from "@codemirror/view";

/** Shows a panel, or none. */
export const setPanel = StateEffect.define<Tooltip | null>();

export const panelField = StateField.define<Tooltip | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setPanel)) return effect.value;
    return tr.docChanged || tr.selection ? null : value;
  },
  provide: (field) => showTooltip.from(field),
});

/** Closes the panel and gives the focus back to the code. */
export function closePanel(view: EditorView): void {
  if (view.state.field(panelField, false) === null) return;
  view.dispatch({ effects: setPanel.of(null) });
  view.focus();
}

/** The names of the commands a control or a key opens. */
export type Command = "rename" | "code-actions" | "references";
