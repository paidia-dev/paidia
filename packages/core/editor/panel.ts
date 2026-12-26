/**
 * The one small panel the editor shows at the cursor for a request that asks the reader
 * something (docs/plan.md D94): the box for a rename's new name, the lists of references and
 * of code actions. The field is here, in the `full` rung's chunk; what fills a panel is the lazy
 * `refactor.ts`, loaded by the first key or control press that needs it. Here too stands why the
 * editor changed nothing (`sayRefused`, D213). A panel is a CodeMirror tooltip: it closes with Escape,
 * when the text or the selection changes, and gives the focus back to the editor if it has it.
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

/** The element that has the focus, inside the shadow roots it is in. */
export function focusAt(): Element | null {
  let at = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at;
}

/**
 * Closes the panel, if there is one; whether there was. The code gets the focus back from it, and from nowhere else: the
 * answer that closes it may come once the reader types in another field of the page.
 */
export function closePanel(view: EditorView): boolean {
  if (!view.state.field(panelField, false)) return false;
  const focused = view.dom.contains(focusAt());
  view.dispatch({ effects: setPanel.of(null) });
  if (focused) view.focus();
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
