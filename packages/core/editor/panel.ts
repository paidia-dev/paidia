/**
 * The one small panel the editor shows at the cursor for a request that asks the reader
 * something (docs/plan.md D94): the box for a rename's new name, the lists of references and
 * of code actions. The field is here, in the `full` rung's chunk; what fills a panel is the lazy
 * `refactor.ts`, loaded by the first key or control press that needs it. Here too stands why the
 * editor changed nothing (`sayRefused`, D213). A panel is a CodeMirror tooltip: it closes with Escape,
 * when the text or the selection changes, and gives the focus back to the editor.
 */
import { Prec, StateEffect, StateField } from "@codemirror/state";
import { EditorView, keymap, type Tooltip, showTooltip } from "@codemirror/view";

/** Shows a panel, or none. */
export const setPanel = StateEffect.define<Tooltip | null>();

export const panelField = StateField.define<Tooltip | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setPanel)) return effect.value;
    return tr.docChanged || tr.selection ? null : value;
  },
  provide: (field) => [
    showTooltip.from(field),
    // Before the editor's own Escape, for a panel that leaves the focus in the code.
    Prec.highest(keymap.of([{ key: "Escape", run: closePanel }])),
  ],
});

/** Closes the panel, if there is one, and gives the focus back to the code; whether there was. */
export function closePanel(view: EditorView): boolean {
  if (!view.state.field(panelField, false)) return false;
  view.dispatch({ effects: setPanel.of(null) });
  view.focus();
  return true;
}

/** Says at the cursor, and to a screen reader, that an answer of the server's was refused (D213). */
export function sayRefused(view: EditorView): void {
  const words = view.state.phrase("Nothing changed: this would also change code you cannot edit");
  const create = () => {
    const dom = document.createElement("div");
    dom.className = "pg-panel pg-refused";
    dom.textContent = words;
    return { dom };
  };
  const { head: pos } = view.state.selection.main;
  view.dispatch({
    effects: [setPanel.of({ pos, above: false, create }), EditorView.announce.of(words)],
  });
}

/** The names of the commands a control or a key opens. */
export type Command = "rename" | "code-actions" | "references";
