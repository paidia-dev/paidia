/**
 * A file of the server's own, such as a library's, that a definition is in (docs/plan.md D187): a panel
 * below the code inside the editor's box, with the file's name, its text in the code's colours, the
 * cursor on the definition, and a button that closes it, as Escape does. It has the focus while it is
 * open and gives it back to the code. A chunk of its own, loaded with the first such file.
 *
 * The text is the server's, so it is text and nothing else: read-only, with no language server, and never
 * part of the program. A second file takes the place of the first.
 */
import { defaultKeymap } from "@codemirror/commands";
import { language } from "@codemirror/language";
import { EditorState, StateEffect, StateField } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  type Panel,
  type PanelConstructor,
  showPanel,
} from "@codemirror/view";
import { oneLine } from "../../data/one-line.ts";
import type { Position } from "../../protocol/index.ts";
import { TOKEN_COLOURS } from "../editor.ts";
import { offsetOf } from "./code.ts";
import { turnMarks } from "./turns.ts";

export interface LibraryFile {
  readonly uri: string;
  readonly text: string;
  /** Where the definition starts. */
  readonly at: Position;
}

/** What a file is called: the path in its address, as one line. */
export function fileName(uri: string): string {
  let path = "";
  try {
    path = decodeURIComponent(new URL(uri).pathname).replace(/^\/+/, "");
  } catch {
    // The server's own words: the address as it is.
  }
  return oneLine(path) || oneLine(uri);
}

const show = StateEffect.define<PanelConstructor | null>();
const shown = StateField.define<PanelConstructor | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(show)) return effect.value;
    return value;
  },
  provide: (field) => showPanel.from(field),
});

const panelOf =
  (file: LibraryFile): PanelConstructor =>
  (view): Panel => {
    const close = () => {
      view.focus();
      view.dispatch({ effects: show.of(null) });
      return true;
    };
    const name = fileName(file.uri);
    const title = document.createElement("span");
    title.textContent = name;
    const button = document.createElement("button");
    button.type = "button";
    button.name = "close";
    button.textContent = "×";
    const label = () => button.setAttribute("aria-label", view.state.phrase("close"));
    label();
    button.addEventListener("click", close);
    const head = document.createElement("div");
    head.append(title, button);
    const dom = document.createElement("div");
    dom.className = "cm-panel pg-library";
    dom.append(head);

    const state = EditorState.create({
      doc: file.text,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        drawSelection(),
        EditorState.readOnly.of(true),
        EditorView.contentAttributes.of({ "aria-label": name, "aria-readonly": "true" }),
        view.state.facet(language)?.extension ?? [],
        TOKEN_COLOURS,
        turnMarks,
        view.lineWrapping ? EditorView.lineWrapping : [],
        keymap.of([{ key: "Escape", run: close }, ...defaultKeymap]),
      ],
    });
    const at = offsetOf(state.doc, file.at);
    const reader = new EditorView({
      parent: dom,
      root: view.root as Document | ShadowRoot,
      state: state.update({ selection: { anchor: at } }).state,
      scrollTo: EditorView.scrollIntoView(at, { y: "center" }),
    });
    return { dom, mount: () => reader.focus(), update: label, destroy: () => reader.destroy() };
  };

/** Shows `file` below the code of `view`, and moves the focus into it. */
export function openLibrary(view: EditorView, file: LibraryFile): void {
  const panel = panelOf(file);
  view.dispatch({
    effects:
      view.state.field(shown, false) === undefined
        ? StateEffect.appendConfig.of(shown.init(() => panel))
        : show.of(panel),
  });
}
