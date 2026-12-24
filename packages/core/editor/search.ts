/**
 * Search in the reader's code (docs/plan.md D169): CodeMirror's search panel, below the code inside
 * the editor's box, with replacing unless the editor is read-only. A chunk of its own, loaded by
 * the first Ctrl/⌘+F. In the panel's field the same key is the browser's own: nothing here binds
 * it. Enter and F3 or Ctrl/⌘+G go to the next match, with Shift to the one before; Escape in the panel
 * closes it and gives the focus back. In the code Escape stays the editor's, so that the next Tab
 * leaves it.
 */
import {
  closeSearchPanel,
  findNext,
  findPrevious,
  openSearchPanel,
  search,
  SearchQuery,
  setSearchQuery,
} from "@codemirror/search";
import { EditorState, type Extension, StateEffect, Transaction } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { gutterNumber, readersCode } from "./code.ts";

/**
 * Each query finds the reader's code alone: the text around it is hidden, folded or fixed, and not
 * theirs.
 */
const inCode: Extension = EditorState.transactionFilter.of((tr) => {
  const asked = tr.effects.findLast((effect) => effect.is(setSearchQuery))?.value;
  if (!(asked instanceof SearchQuery) || asked.test) return tr;
  const query = new SearchQuery({
    ...asked,
    test: (_match, state, from, to) => {
      const code = readersCode(state);
      return from >= code.from && to <= code.to;
    },
  });
  return [tr, { effects: setSearchQuery.of(query) }];
});

/**
 * CodeMirror has a screen reader hear a match's line as the document counts them, the hidden ones
 * included; the number, the last one it says, becomes the gutter's.
 */
const ownLines: Extension = EditorState.transactionFilter.of((tr) => {
  const event = tr.annotation(Transaction.userEvent);
  if (event !== "select.search" && event !== "input.replace") return tr;
  const { doc } = tr.startState;
  /** The document's line `line` as the gutter numbers it. */
  const own = (line: string) =>
    String(gutterNumber(tr.startState, doc.line(Number(line)).from) ?? line);
  return {
    changes: tr.changes,
    ...(tr.selection ? { selection: tr.selection } : {}),
    scrollIntoView: tr.scrollIntoView,
    userEvent: event,
    effects: tr.effects.map((effect) =>
      effect.is(EditorView.announce)
        ? EditorView.announce.of(effect.value.replace(/\d+(?=\D*$)/, own))
        : effect,
    ),
  };
});

const scope = "editor search-panel";
const KEYS = keymap.of([
  { key: "F3", run: findNext, shift: findPrevious, scope, preventDefault: true },
  { key: "Mod-g", run: findNext, shift: findPrevious, scope, preventDefault: true },
  { key: "Escape", run: closeSearchPanel, scope: "search-panel" },
]);

/**
 * What the panel shows whatever the page styles. Its button "all" selects every match, and the
 * editor has one selection: it is not shown. Nor are the fields for replacing while the code is
 * read-only, which it may become with the panel open.
 */
const PARTS: Extension = [
  EditorView.editorAttributes.compute([EditorState.readOnly], (state) => ({
    class: state.readOnly ? "pg-search-only" : "",
  })),
  EditorView.baseTheme({
    '.cm-search [name="select"], &.pg-search-only .cm-search [name^="replace"]': {
      display: "none",
    },
  }),
];

/** The editors that have the search. */
const ready = new WeakSet<EditorView>();

/** Opens the search and moves the focus into its field. */
export function openSearch(view: EditorView): void {
  if (!ready.has(view)) {
    ready.add(view);
    view.dispatch({
      effects: StateEffect.appendConfig.of([search(), inCode, ownLines, KEYS, PARTS]),
    });
  }
  openSearchPanel(view);
}
