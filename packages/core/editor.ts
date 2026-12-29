/// <reference types="vite/client" />
/**
 * The editor: CodeMirror 6 in a shadow root (docs/plan.md D9–D11).
 *
 * - **Shadow root.** CodeMirror's generated styles then go into a
 *   constructed stylesheet (`adoptedStyleSheets`), which no CSP restricts;
 *   in a document they would be a `<style>` element, which a strict
 *   `style-src` blocks. Custom properties inherit into the shadow root, so
 *   the page's tokens theme it.
 * - **Highlighting** from the package's TextMate grammar before any engine
 *   loads (`textmate`), line by line with the grammar's state carried over.
 * - **The language server** is not here (D114): this is the `basic` rung, and CodeMirror
 *   only. The `lsp` feature's part (`extend()`, D138) adds the extensions of `editor-lsp.ts` (the `full` rung, its own
 *   chunk), which make the editor a client of the model's session (D85): diagnostics, hover,
 *   completion and the rest.
 * - **Problems** (`editor/problems.ts`, D169), the server's and a run's, are drawn on both rungs, with
 *   the keys that go to them and list them. Ctrl/⌘+F loads the search (`editor/search.ts`).
 * - **Read-only** and **wrapped lines** are compartments, reconfigured in place (`setReadOnly`,
 *   `setWrap`, D170): the selection, the scroll position and the history stay.
 * - **Remote changes** (`applyRemote`, D37) are transactions marked
 *   `Transaction.remote`, outside the undo history; the selection maps
 *   through them. A change that does not show it is the reader's (`editor/own-edits.ts`, D192), as
 *   one that a site's extension brings from a collaborator, is reported as remote too.
 *   `onLocalChange` reports every other change.
 */
import {
  createTranslator,
  type MessageKey,
  onLocales,
  resolveLanguage,
  type Translator,
  watchLanguage,
} from "./i18n.ts";
import { editorPhrases } from "./editor/phrases.ts";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import {
  defaultKeymap,
  historyKeymap,
  indentWithTab,
  isolateHistory,
  redo,
  redoDepth,
  simplifySelection,
  undo,
  undoDepth,
} from "@codemirror/commands";
import { StreamLanguage, type StreamParser, syntaxHighlighting } from "@codemirror/language";
import {
  ChangeSet,
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  type Extension,
  Facet,
  Prec,
  RangeSet,
  StateEffect,
  StateField,
  type Text,
  Transaction,
} from "@codemirror/state";
import {
  closeHoverTooltips,
  Decoration,
  type DecorationSet,
  drawSelection,
  EditorView,
  type GutterMarker,
  gutterLineClass,
  gutters,
  hasHoverTooltips,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { Tag, tagHighlighter } from "@lezer/highlight";
import type { EditorAid } from "../data/attributes.ts";
import type { RemovedLine } from "../data/diff-fence.ts";
import type { Marker } from "../data/fence.ts";
import type { Diagnostic, Manifest, Position, Range } from "../protocol/index.ts";
import { checkChanges, diffText, type TextChange } from "./changes.ts";
import { type ExtensionSlot, extender } from "./editor/extend.ts";
import {
  codeReader,
  positionAt,
  type ReadersCode,
  readersCode,
  togglePrelude,
} from "./editor/code.ts";
import { fixedCells, fixedLines, tailExtension } from "./editor/fixed.ts";
import { clearHistory, historyMark, noteOf, noting, undoHistory } from "./editor/history.ts";
import { ownEdits } from "./editor/own-edits.ts";
import { upright } from "./editor/selection.ts";
import {
  problemsAtCursor,
  problemsExtension,
  serverProblems,
  TO_PROBLEM,
} from "./editor/problems.ts";
import { turnMarks } from "./editor/turns.ts";
import { syntaxExtension } from "./editor/typing.ts";
import type { GrammarState, Token } from "./highlight.ts";
import type { Highlighter } from "./highlighter.ts";
import { isScrolling } from "./scrolls.ts";
import { adoptStyles, isUnstyled, keepSlot, sheetOf } from "./styles.ts";
import { LITERAL, ROLES, TEXT } from "./token-roles.ts";
// The default look and what the editor needs whatever the page styles (D76).
import CSS from "./editor.css?raw";
import REQUIRED_CSS from "./editor-required.css?raw";
import { suffixOf } from "../data/chain.ts";
import { type Prefix, type PrefixLayout, prefixLayout } from "../data/prefix.ts";

export type { Diagnostic, Position, Range };

/** The prefix changed in place (D92): its new layout. */
export const setLayout = StateEffect.define<PrefixLayout>();

/** Marks the transaction that writes the new prefix: the one change the filter lets through. */
export const prefixChange = Annotation.define<boolean>();

/**
 * The line in place of the folded code: a button that unfolds it, or folds it again. With a `setup` in
 * it, it says that hidden code runs first (D242).
 */
class PreludeToggle extends WidgetType {
  readonly lines: number;
  readonly setup: boolean;
  readonly open: boolean;
  readonly t: Translator;
  constructor(lines: number, setup: boolean, open: boolean, t: Translator) {
    super();
    this.setup = setup;
    this.t = t;
    this.lines = lines;
    this.open = open;
  }
  override eq(other: PreludeToggle): boolean {
    return other.lines === this.lines && other.setup === this.setup && other.open === this.open;
  }
  toDOM(view: EditorView): HTMLElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "pg-prelude-toggle";
    button.setAttribute("aria-expanded", String(this.open));
    button.textContent = `${this.open ? "▾" : "▸"} ${this.t(this.setup ? "setupToggle" : "preludeToggle", { count: this.lines })}`;
    button.addEventListener("click", () =>
      view.dispatch({ effects: togglePrelude.of(!this.open) }),
    );
    return button;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

/**
 * The line the toggle will take, held empty while there is none (`reserve`). A cell that builds
 * on others (D92) has its first dependency resolve after the first paint, and the code must not
 * move then (D106). The same box as the toggle; nothing to see, hear or focus.
 */
class ReserveLine extends WidgetType {
  override eq(): boolean {
    return true;
  }
  toDOM(): HTMLElement {
    const line = document.createElement("button");
    line.type = "button";
    line.className = "pg-prelude-reserve";
    line.tabIndex = -1;
    line.disabled = true;
    line.setAttribute("aria-hidden", "true");
    line.textContent = " ";
    return line;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

/**
 * The prefix is not the reader's (D49, D157). A change that reaches into it is cut or refused. Cut,
 * if it is the reader's typing, paste or deletion over a selection that starts in the prefix
 * (Shift+Up over the folded lines): its part in the prefix is dropped and the rest made, keeping
 * what it inserts, the cursor after it, as on `plain`, which has no prefix to select, and as
 * CodeMirror's `changeFilter` cuts at a read-only range. The text after the code (D197) is guarded
 * the same way at its end. Refused whole, if it is any other change (a completion's range, a drop,
 * an extension's edit): cut, its text would stand beside the prefix it meant to replace, and a run
 * would read that text twice.
 */
export function prefixGuard(): Extension {
  return EditorState.transactionFilter.of((tr) => {
    if (tr.annotation(prefixChange)) return tr;
    const { from: start, to: stop } = readersCode(tr.startState);
    let touches = false;
    // An insertion at either end is the code's: the end of the code is where its last line ends.
    tr.changes.iterChangedRanges((fromA, toA) => {
      if (fromA < start || toA > stop) touches = true;
    });
    if (!touches) return tr;
    const typed =
      (tr.isUserEvent("input") && !tr.isUserEvent("input.complete")) || tr.isUserEvent("delete");
    if (!typed) return { effects: tr.effects };
    const changes: { from: number; to: number; insert: Text }[] = [];
    tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
      if (toA <= start && fromA < start) return;
      if (fromA >= stop && toA > stop) return;
      const from = Math.max(fromA, start);
      changes.push({ from, to: Math.min(toA, stop), insert: inserted });
    });
    // Wholly in a fixed part: nothing is made, and the caret stays where it is.
    if (changes.length === 0) return { effects: tr.effects };
    const set = ChangeSet.of(changes, tr.startState.doc.length);
    const head = Math.min(Math.max(tr.startState.selection.main.head, start), stop);
    return {
      changes: set,
      selection: EditorSelection.single(set.mapPos(head, 1)),
      effects: tr.effects,
      scrollIntoView: tr.scrollIntoView,
    };
  });
}

/**
 * The prefix in the editor (packages/data/prefix.ts, D49): read-only, the setup, the
 * prelude and the documents of the cells this one builds on (D92) folded
 * behind one toggle, the cells it only reads (D201) hidden, the cursor stepping over what is hidden, and line numbers
 * counted from the code. With `reserve`, the toggle's line is kept free until there is one. Its field
 * is the one that knows where the code is (`editor/code.ts`, D213); `tail` is the length of the fixed
 * text at the document's end; the lines have numbers where `numbered` says so.
 */
export function prefixExtension(
  initial: PrefixLayout,
  t: Translator,
  reserve: boolean,
  fixed: { prelude: boolean; tail: number; numbered: boolean },
): Extension {
  const shownPrelude = fixed.prelude;
  const hidden = (state: EditorState, layout: PrefixLayout, open: boolean) => {
    const { usesEnd, readsEnd, setupEnd, end } = layout;
    const ranges = [];
    // A block replacement covers whole lines: up to the line break before the next part.
    if (readsEnd > usesEnd)
      ranges.push(Decoration.replace({ block: true }).range(usesEnd, readsEnd - 1));
    // What one toggle folds: the used cells' documents (D92), then the setup and the prelude. It stands
    // where the first is. A prelude that is shown (D197) is always open, in lines of its own.
    const folds = [
      { from: 0, to: usesEnd },
      { from: readsEnd, to: shownPrelude ? setupEnd : end },
    ].filter(({ from, to }) => to > from);
    const [first] = folds;
    if (first) {
      const toggle = new PreludeToggle(
        layout.usesLines + layout.setupLines + (shownPrelude ? 0 : layout.preludeLines),
        layout.setupLines > 0,
        open,
        t,
      );
      if (open)
        ranges.push(Decoration.widget({ widget: toggle, block: true, side: -1 }).range(first.from));
      for (const { from, to } of folds) {
        if (!open) {
          const widget = from === first.from ? { widget: toggle } : {};
          ranges.push(Decoration.replace({ ...widget, block: true }).range(from, to - 1));
          continue;
        }
        for (let at = from; at < to; ) {
          const line = state.doc.lineAt(at);
          ranges.push(Decoration.line({ class: "pg-prelude-line" }).range(line.from));
          at = line.to + 1;
        }
      }
    } else if (reserve) {
      ranges.push(
        Decoration.widget({ widget: new ReserveLine(), block: true, side: -1 }).range(setupEnd),
      );
    }
    return Decoration.set(ranges, true);
  };
  /** The prelude's lines as fixed ones (D197): lines of their own and their cells of the gutter. */
  const marked = (state: EditorState, layout: PrefixLayout) =>
    shownPrelude && layout.end > layout.setupEnd
      ? {
          lines: Decoration.set(fixedLines(state, layout.setupEnd, layout.end), true),
          cells: fixedCells(state, layout.setupEnd, layout.end),
        }
      : { lines: Decoration.none, cells: RangeSet.empty };
  const folds = StateField.define<{
    layout: PrefixLayout;
    open: boolean;
    decorations: DecorationSet;
    lines: DecorationSet;
    cells: RangeSet<GutterMarker>;
  }>({
    create: (state) => ({
      layout: initial,
      open: false,
      decorations: hidden(state, initial, false),
      ...marked(state, initial),
    }),
    update(value, tr) {
      let { layout, open } = value;
      let changed = false;
      for (const effect of tr.effects) {
        if (effect.is(togglePrelude) && effect.value !== open) {
          open = effect.value;
          changed = true;
        } else if (effect.is(setLayout)) {
          layout = effect.value;
          changed = true;
        }
      }
      if (changed)
        return {
          layout,
          open,
          decorations: hidden(tr.state, layout, open),
          ...marked(tr.state, layout),
        };
      // Otherwise the prefix is unchanged, so its decorations keep their places.
      return value;
    },
    provide: (field) => [
      EditorView.decorations.from(field, (v) => v.decorations),
      EditorView.decorations.from(field, (v) => v.lines),
      gutterLineClass.from(field, (v) => v.cells),
      EditorView.atomicRanges.of((view) => view.state.field(field).decorations),
    ],
  });
  return [
    folds,
    codeReader.of((state) => {
      const { layout } = state.field(folds);
      return {
        from: layout.end,
        to: state.doc.length - fixed.tail,
        // A prelude that is shown is numbered with the code.
        numberedFrom: shownPrelude ? layout.setupEnd : layout.end,
      };
    }),
    prefixGuard(),
    fixed.numbered
      ? lineNumbers({
          formatNumber: (n, state) => {
            const first = state.doc.lineAt(readersCode(state).numberedFrom).number;
            return n >= first ? String(n - first + 1) : "";
          },
        })
      : [],
    // The text after the code: the document's last lines, numbered on from the code's.
    fixed.tail > 0 ? tailExtension : [],
    // Select all selects the reader's code: a selection over the hidden lines
    // would let the browser's own editing reach them. Ctrl+End goes to where the code ends.
    keymap.of([
      {
        key: "Mod-a",
        run: (view) => {
          const { from, to } = readersCode(view.state);
          view.dispatch({
            selection: EditorSelection.single(from, to),
            userEvent: "select",
          });
          return true;
        },
      },
      ...(fixed.tail > 0
        ? [
            {
              key: "Mod-End",
              run: (view: EditorView) => {
                view.dispatch({
                  selection: EditorSelection.cursor(readersCode(view.state).to),
                  scrollIntoView: true,
                  userEvent: "select",
                });
                return true;
              },
              shift: (view: EditorView) => {
                view.dispatch({
                  selection: EditorSelection.single(
                    view.state.selection.main.anchor,
                    readersCode(view.state).to,
                  ),
                  scrollIntoView: true,
                  userEvent: "select",
                });
                return true;
              },
            },
          ]
        : []),
    ]),
  ];
}

/** One Lezer tag per role and font style, so that CodeMirror's highlighter gives the same classes as `toHtml`. */
const TAGS = Object.fromEntries(
  [...ROLES, "italic", "bold", "underline"].map((role) => [`pg-t-${role}`, Tag.define()]),
) as Record<string, Tag>;

/** What the syntax tree calls its nodes. Made once: CodeMirror keeps a node type for each tag it meets. */
const TOKEN_TABLE = { ...TAGS, [LITERAL]: /* @__PURE__ */ Tag.define() };

interface LineState {
  /**
   * The grammar's state at the start of the next line, known once this one is tokenized: CodeMirror may
   * leave a long line before its end.
   */
  state: GrammarState | undefined;
  /** The current line's tokens. */
  tokens: Token[];
  /** Where a bracket of the line is a character. */
  literals: { from: number; to: number }[];
}

/** The colours of the code's tokens. */
export const TOKEN_COLOURS: Extension = /* @__PURE__ */ syntaxHighlighting(
  /* @__PURE__ */ tagHighlighter(
    /* @__PURE__ */ Object.entries(TAGS).map(([cls, tag]) => ({ tag, class: cls })),
  ),
);

/** Code in the editor's language as nodes with its colours, for what stands beside the code (D227). */
export const paintCode = Facet.define<(code: string) => Node, ((code: string) => Node) | undefined>(
  { combine: (values) => values[0] },
);

/** A CodeMirror language from a TextMate grammar (docs/plan.md D9). */
export function textmate(highlighter: Highlighter, language: string): Extension {
  const parser: StreamParser<LineState> = {
    name: language,
    startState: () => ({ state: undefined, tokens: [], literals: [] }),
    copyState: (s) => ({ ...s }),
    token(stream, s) {
      if (stream.sol()) {
        const result = highlighter.tokenizeLine(language, stream.string, s.state);
        Object.assign(s, result);
      }
      const { pos } = stream;
      const token = s.tokens.find((t) => t.from <= pos && t.to > pos);
      // A string stays one node: CodeMirror takes a quote for the closing one if the text before it is
      // one with the opening quote. That it is text, its class says.
      const literal = TEXT.test(token?.classes ?? "")
        ? undefined
        : s.literals.find((l) => l.to > pos);
      const inside = literal !== undefined && literal.from <= pos;
      stream.pos = Math.min(
        token?.to ?? stream.string.length,
        (inside ? literal.to : literal?.from) ?? stream.string.length,
      );
      const names = token?.classes.split(" ").filter((c) => c in TAGS) ?? [];
      if (inside) names.push(LITERAL);
      return names.length > 0 ? names.join(" ") : null;
    },
    blankLine(s) {
      s.state = highlighter.tokenizeLine(language, "", s.state).state;
    },
    tokenTable: TOKEN_TABLE,
  };
  return [
    StreamLanguage.define(parser),
    TOKEN_COLOURS,
    paintCode.of((code) => highlighter.spans(language, code)),
  ];
}

/**
 * The parts a page can style from outside (docs/plan.md D76): CodeMirror's
 * elements that its attribute facets do not reach get a `part` when they
 * appear. The editor's host exports them all (`exportparts`).
 */
const EDITOR_PARTS: [selector: string, part: string][] = [
  [".cm-scroller", "editor-scroller"],
  [".cm-gutters", "editor-gutters"],
  [".cm-lineNumbers", "editor-line-numbers"],
  [".cm-tooltip", "editor-tooltip"],
  [".pg-prelude-toggle", "prelude-toggle"],
  [".pg-note-file", "note-file"],
];
export const EDITOR_PART_NAMES = [
  "editor-view",
  "editor-content",
  ...EDITOR_PARTS.map(([, part]) => part),
];

/** Gives CodeMirror's other elements their part names, now and as they are made. */
function exposeParts(view: EditorView): () => void {
  const all = EDITOR_PARTS.map(([selector]) => selector).join(", ");
  const mark = (el: Element) => {
    for (const [selector, part] of EDITOR_PARTS)
      if (el.matches(selector)) el.setAttribute("part", part);
  };
  const scan = (root: Element) => {
    mark(root);
    for (const el of root.querySelectorAll(all)) mark(el);
  };
  scan(view.dom);
  const observer = new MutationObserver((records) => {
    for (const record of records)
      for (const node of record.addedNodes) if (node instanceof Element) scan(node);
  });
  observer.observe(view.dom, { childList: true, subtree: true });
  return () => observer.disconnect();
}

let sheets: { required: CSSStyleSheet; defaults: CSSStyleSheet } | undefined;
function editorSheets() {
  sheets ??= { required: sheetOf(REQUIRED_CSS), defaults: sheetOf(CSS) };
  return sheets;
}

export interface EditorOptions {
  /** The element whose shadow root holds the editor (created when it has none). */
  host: HTMLElement;
  /** The reader's code, with `\n` for each line break. */
  doc: string;
  /** Text before the code that the package sees, not the reader's (D49). */
  prefix?: Prefix;
  /**
   * Keep the line the prelude's toggle takes free while there is none, so that a toggle that
   * appears later moves nothing (a cell with `depends-on`, D92, D106).
   */
  reserve?: boolean;
  /**
   * What stands fixed beside the reader's code (D197): the prefix's prelude, unfolded and numbered
   * with the code, and a text after the code, which ends the document as lines of their own, with
   * the manifest's `terminator` before it as the package reads it. Neither is the reader's.
   */
  fixed?: { prelude?: boolean; after?: string; terminator?: string };
  /**
   * The package's highlighting: its highlighter, and its grammar's name in `language`. None where the
   * playground has the colours off (`disable`), and none was fetched.
   */
  highlighter?: Highlighter;
  language: string;
  /** How the language is typed: the manifest's `editor`, whole (D9). */
  syntax?: Manifest["editor"] | undefined;
  readOnly?: boolean;
  /**
   * Each key pressed in the editor, before the editor's own keys: `true` when it pressed a
   * control (D116, D138), and the editor does nothing else with it. The event is the reader's
   * action (D115). With it, the editor's description says Ctrl/⌘+Enter runs.
   */
  onKey?: (event: KeyboardEvent) => boolean;
  /**
   * After each update that changed the code: the code now. `remote` unless every change in it was
   * the reader's or one of `applyLocal`, `setText` and `insert`. A change that `applyRemote`,
   * `applyLocal` or `setText` makes is reported before that call returns: the model names who made
   * it only then. A `remote` one that none of them made is somebody else's text, and makes the code
   * foreign (D192).
   */
  onChange?: (now: { readonly text: string; readonly remote: boolean }) => void;
  /**
   * Each change of the code in an update that is not `remote`: its `changes`, against the
   * code before it (offsets in the code, not the document), and the code after it, `text`. `typed`: the
   * reader's own typing, pasting or deleting (not undo, redo, a format, a completion or a fix).
   * `history`: a step of the editor's undo history, back or forth, that may bring back what the
   * code held at the last `markHistory()`; without that method, any step. So is any other way the
   * editor brings earlier text back (a local history, a restored draft, a kill ring), and none of
   * them is `typed`. In a document that held foreign text it makes the code foreign again (D115);
   * of an editor that leaves this out, only a step back to a whole foreign text is recognized.
   * `note`: the one that `applyLocal` or `setText` gave this change, or the change that this step makes
   * again; of one that it takes back, with `before` and `after` in each other's place. A step whose text is gone
   * since has no `changes`, and `onChange` does not follow it.
   */
  onLocalChange?: (change: {
    readonly changes: readonly TextChange[];
    readonly text: string;
    readonly typed: boolean;
    readonly history?: boolean;
    readonly note?: HistoryNote | undefined;
  }) => void;
  /** The editor takes focus. */
  onFocus?: () => void;
  /** Accessible name, the site's own text. */
  label?: string;
  /** The language's name: without a `label` the editor is called after it, in the reader's language. */
  name?: string;
  /** Key bindings: CodeMirror's (default), or Vim's, loaded on first use. */
  keymap?: Keymap;
  /** Long lines wrap instead of scrolling (D170). An editor that always wraps them ignores it. */
  wrap?: boolean;
  /** What the playground turned off (`disable`): an editor leaves out what it has of it. */
  disabled?: ReadonlySet<EditorAid>;
  /** Why no language server answers now, for Ctrl/Cmd+I to say (default: `nothingYet`). */
  unavailable?: () => MessageKey;
  /**
   * The words of the editor's own controls (default: the host's language, from `lang`, followed:
   * a page that switches its language, or registers a catalogue, changes the editor's words).
   */
  text?: Translator;
}

export type Keymap = "default" | "vim";

/**
 * What the model says of the code before a change of its own and after it, such as the example that it belongs
 * to (D263). An editor with an undo keeps it with the step and gives it back (`onLocalChange`), whatever became of
 * the text since; it reads nothing of it.
 */
export interface HistoryNote {
  readonly before: unknown;
  readonly after: unknown;
}

/**
 * What an editor draws over the reader's code besides its text (docs/plan.md D90); positions
 * count the reader's code. The marks follow the reader's edits.
 */
export interface EditorDecorations {
  /** Lines (from 1) and words to mark: `markers`, matched against the code as it changes. */
  readonly markers?: readonly Marker[];
  /** Source ranges that parts of an output map to, with the number of their band (1 to 8). */
  readonly bands?: readonly { readonly n: number; readonly range: Range }[];
  /** Deleted lines of a `diff` fence, shown above the line they stood before, never in the code. */
  readonly removed?: readonly RemovedLine[];
}

/** What `disable` may name (docs/plan.md D69): the words of the attribute's row, `EDITOR_AIDS`. */
export type { EditorAid };

/**
 * Whether typing was the last thing the reader did in the editor: a server that comes later asks then (D178).
 * A key ends it until it types something, so a run by the keys and Escape do too.
 */
export const justTyped = ViewPlugin.define(
  () => ({
    typed: false,
    update({ transactions }: ViewUpdate) {
      for (const tr of transactions)
        if (tr.docChanged || tr.selection) this.typed = tr.isUserEvent("input.type");
    },
  }),
  {
    // An observer: it hears the keys too that a handler takes.
    eventObservers: {
      keydown({ key }) {
        // Not Ctrl+Space, which asks for the list, nor a modifier alone. A space typed is an input of its own.
        if (key !== " " && !/^(Shift|Control|Alt|AltGraph|Meta)$/.test(key)) this.typed = false;
      },
    },
  },
);

/** Reads the hover at the cursor as text for a screen reader; the language-server extensions provide it. */
export const hoverReader = Facet.define<
  (view: EditorView) => Promise<string | null>,
  ((view: EditorView) => Promise<string | null>) | undefined
>({
  combine: (values) => values[0],
});

/** What an editor part knows of the text at the cursor without a server (D260), read out before the server's hover. */
export const hoverWords = Facet.define<(state: EditorState) => string | undefined>();

/**
 * What the model needs of an editor (D114): the interface a site's own editor implements
 * (`attach(host, { editor })`); the built-in one is `createEditor`. What an editor may lack is
 * optional, and the model asks before it calls (D213). What the features draw
 * (the session's diagnostics and completion, the marks) comes as editor parts through
 * `extend()`; an adapter without it draws none. An editor with an undo of its own says which
 * changes are its steps (`onLocalChange`'s `history`), as they may bring a stranger's text back.
 * The code has `\n` for each line break (D38): in what the editor is given, in what it says
 * (`text()`, `onChange`, `onLocalChange`) and in every offset.
 */
export interface EditorAdapter {
  /**
   * Adds CodeMirror configuration after the editor's own, in a slot of its own that `set()`
   * replaces and `remove()` empties in place (D138). The model extends each feature's editor
   * part into it, at every mount. An editor that is not CodeMirror leaves this out (`plain`).
   */
  extend?(extension: Extension): ExtensionSlot;
  /**
   * Where the reader's code is in the document of `state`, the editor's CodeMirror state, read again
   * after each change (D213): each editor part asks it. An editor whose document is the code alone
   * leaves it out.
   */
  readersCode?(state: EditorState): ReadersCode;
  /** Allows or refuses the reader's edits, in place: the selection, scroll and history stay. */
  setReadOnly(readOnly: boolean): void;
  /** Switches the key bindings (the `keymap` attribute). An editor with one set of keys leaves it out. */
  setKeymap?(keymap: Keymap): Promise<void>;
  /**
   * Wraps long lines or lets them scroll, in place: the selection and history stay (D170). An
   * editor that has only one way leaves it out.
   */
  setWrap?(wrap: boolean): void;
  /**
   * Colours the code of an editor that was made without a `highlighter`, as its grammar did not load
   * at first (D247). An editor without it stays uncoloured then.
   */
  setHighlighter?(highlighter: Highlighter): void;
  /**
   * Applies another writer's changes, against the current code: no undo
   * entry and no `onLocalChange`. Throws a RangeError for an invalid set.
   */
  applyRemote(changes: readonly TextChange[]): void;
  /**
   * What the undo history holds now is from before: `onLocalChange` says `history` of a step that
   * may bring it back, and no longer of a later one. The model calls it once other text took a
   * foreign one's place (D115).
   *
   * An editor has it only if it can count its steps both back and forth. What it cannot count is
   * from before: a step joined with one from before, a history that dropped its oldest steps, steps
   * rebased on a change from outside, a second undo stack (a plugin's, a collaborative one). An
   * editor that cannot tell leaves the method out, and says `history` of each step.
   *
   * Until the first call nothing is from before: give each playground an editor with an empty
   * history. One reused from another playground, or kept over `detach()` and `attach()`, brings its
   * steps along, and is marked at the start only if this playground replaced a foreign text.
   */
  markHistory?(): void;
  /**
   * Leaves nothing to undo or redo. The model calls it once another program took the place of the one before, such as
   * the one that is kept under another key (D236): a step from before would write the one into the other.
   */
  clearHistory?(): void;
  /**
   * The undo history as the editor's keys move it (D171): whether there is a step back and one
   * forth, read after each change, and the steps, each told to `onLocalChange` as the keys' are. An
   * editor without it has no Undo and Redo buttons.
   */
  readonly history?: {
    readonly undoable: boolean;
    readonly redoable: boolean;
    undo(): void;
    redo(): void;
  };
  /**
   * Applies changes that the page makes for the reader: `onLocalChange`, not `typed`, and a step of their
   * own to undo, which keeps `note`.
   */
  applyLocal(changes: readonly TextChange[], note?: HistoryNote): void;
  /** The selection in the code, as offsets into it (clamped to the code). */
  selection(): { from: number; to: number };
  /**
   * Replaces the code as a local change (Reset): `onLocalChange`, not `typed`. With an undo history
   * it is one step of it, which keeps `note`.
   */
  setText(text: string, note?: HistoryNote): void;
  /**
   * Replaces the prefix in place (D92): one transaction outside the undo history, so the
   * reader's history, selection, scroll and the fold stay. The code must be the same. An editor
   * that shows the code alone leaves it out: a run and the language server still read the prefix, and
   * the console says once that hidden code is not seen.
   */
  setPrefix?(prefix: Prefix): void;
  /** The reader's code, without the prefix. */
  text(): string;
  /**
   * Inserts text at the end of the code or in place of the selection, as `applyLocal` does; false in a
   * read-only editor.
   */
  insert(text: string, at: "end" | "cursor"): boolean;
  /** Takes focus, the cursor moved to the start or end of the code if asked. */
  focus(at?: "start" | "end"): void;
  destroy(): void;
}

/** Makes an editor in `options.host` (what `attach(host, { editor })` takes). */
export type EditorFactory = (options: EditorOptions) => EditorAdapter;

/** The built-in editor: CodeMirror, whose view a host may use. */
export interface Editor extends EditorAdapter {
  readonly view: EditorView;
  extend(extension: Extension): ExtensionSlot;
  /** Vim's bindings load on first use. */
  setKeymap(keymap: Keymap): Promise<void>;
  setPrefix(prefix: Prefix): void;
  /** Says the editor's own words (its name, its keys, CodeMirror's phrases) in another translator's language. */
  setTranslator(t: Translator): void;
}

/**
 * What a screen reader hears about the editor's keys: Tab indents, and does not trap (D61). Ctrl+I and
 * Ctrl+F are Vim's own with its bindings; on an Apple keyboard the editor's are with ⌘.
 */
function keysDescription(
  run: boolean,
  keymap: Keymap,
  t: Translator,
  on: (aid: EditorAid) => boolean,
): string {
  const apple = /Mac|iPhone|iPad/.test(navigator.platform);
  const mod = apple ? t("modCommand") : t("modControl");
  const vim = keymap === "vim";
  const taken = vim && !apple;
  return [
    t(vim ? "keysIndentVim" : "keysIndent"),
    ...(taken ? [] : [t("keysType", { mod })]),
    ...(on("problems") ? [t("keysProblems", { mod })] : []),
    ...(taken || !on("search") ? [] : [t("keysSearch", { mod })]),
    ...(run ? [t("keysRun", { mod })] : []),
  ].join(" ");
}

/** The problem at the cursor, else what the parts and the language server say there, as plain text for a screen reader. */
async function hoverText(
  view: EditorView,
  problems: string,
  unavailable: () => string,
  nothing: () => string,
): Promise<string> {
  if (problems) return problems;
  const words = view.state.facet(hoverWords).flatMap((say) => say(view.state) ?? []);
  const read = view.state.facet(hoverReader);
  const said = await read?.(view).catch(() => null);
  if (said) words.push(said);
  return words.join("\n") || (read ? nothing() : unavailable());
}

/** The language server's diagnostics, as LSP gives them, at their places in the document now. */
export function diagnosticsIn(state: EditorState): Diagnostic[] {
  return serverProblems(state).map(({ from, to, link: _, ...diagnostic }) => ({
    ...diagnostic,
    range: { start: positionAt(state.doc, from), end: positionAt(state.doc, to) },
  }));
}

/** Long lines wrap (D170). */
const wrapExtension = (wrap: boolean): Extension => (wrap ? EditorView.lineWrapping : []);

/**
 * Escape closes what the pointer showed over the code, wherever the focus is, and does nothing else
 * (WCAG 1.4.13, D185): it is taken before the editor, Vim's keys or a full window has it. Of what F8
 * opened the second one is: with the first, Tab goes to the link in it (D169).
 */
const escapeTooltip = ViewPlugin.define((view) => {
  const page = view.dom.ownerDocument;
  let byKey = false;
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.isComposing || !hasHoverTooltips(view.state)) return;
    if (byKey) {
      byKey = false;
      return;
    }
    event.preventDefault();
    // The link in it goes with it: the focus goes back to the code.
    if (view.root.activeElement?.closest(".cm-tooltip")) view.focus();
    view.dispatch({ effects: closeHoverTooltips });
  };
  page.addEventListener("keydown", onKey, true);
  return {
    update({ state, transactions }) {
      if (transactions.some((tr) => tr.isUserEvent(TO_PROBLEM))) byKey = true;
      else if (!hasHoverTooltips(state)) byKey = false;
    },
    destroy: () => page.removeEventListener("keydown", onKey, true),
  };
});

/** Read-only, as CodeMirror and as a screen reader know it. */
const accessExtension = (readOnly: boolean): Extension =>
  readOnly
    ? [EditorState.readOnly.of(true), EditorView.contentAttributes.of({ "aria-readonly": "true" })]
    : [];

/** Vim's key bindings (`keymap="vim"`): their chunk loads on first use. */
const VIM = { load: () => import("@replit/codemirror-vim").then((m) => m.vim) };

/** Search in the code: its chunk loads at the first Ctrl/⌘+F. */
const SEARCH = { load: () => import("./editor/search.ts").then((m) => m.openSearch) };

/** What scrolls the host down: the nearest ancestor that does, through shadow roots, or the page. */
function scrollerOf(host: HTMLElement): Element {
  const root = document.documentElement;
  const page = document.scrollingElement ?? root;
  // The window scrolls in place of the body, unless the root has an `overflow` of its own.
  const bodyScrolls = getComputedStyle(root).overflowY !== "visible";
  for (let at: Element | null | undefined = host; at && at !== page; ) {
    if (
      at.scrollHeight > at.clientHeight &&
      /auto|scroll/.test(getComputedStyle(at).overflowY) &&
      (at !== document.body || bodyScrolls)
    )
      return at;
    at = at.assignedSlot ?? at.parentElement ?? (at.getRootNode() as Partial<ShadowRoot>).host;
  }
  return page;
}

/** What stays where it is on the screen as the editor takes the place of the code drawn before it. */
interface Kept {
  readonly scroller: Element;
  /** The first line of the code in sight, from 0; -1: all are above it, and what follows the code stays. */
  readonly line: number;
  readonly at: number;
}

/**
 * What the reader sees of a host whose top is out of sight; `undefined` for any other host, and during
 * a scroll, which keeping the place would end.
 */
function keptPlace(host: HTMLElement): Kept | undefined {
  const scroller = scrollerOf(host);
  const sight = Math.max(0, scroller.getBoundingClientRect().top);
  const drawn = [...host.querySelectorAll(":scope > .pg-static > .pg-line")];
  let { top: at, bottom } = host.getBoundingClientRect();
  if (!drawn[0] || at >= sight || isScrolling(scroller)) return undefined;
  const range = document.createRange();
  const line = drawn.findIndex((element) => {
    range.selectNodeContents(element);
    const rect = range.getBoundingClientRect();
    at = rect.top;
    return element.textContent?.trim() && rect.height > 0 && rect.bottom > sight;
  });
  return { scroller, line, at: line < 0 ? bottom : at };
}

/**
 * The line numbers scroll away with the code (D227): they stand on the page's own ground, which the
 * editor does not know, so code scrolled below them would show through. They and the blank after
 * them count as covered, so the start of a line comes into view with its number.
 */
const scrollingGutters: Extension = [
  gutters({ fixed: false }),
  EditorView.coveredMargins.of((view) => {
    const { contentDOM, scrollDOM } = view;
    const elt = scrollDOM.querySelector(":scope > .cm-gutters-before");
    const line = contentDOM.querySelector(".cm-line");
    if (!elt || !line) return null;
    const blank = Number.parseFloat(getComputedStyle(line).paddingLeft);
    const { width } = elt.getBoundingClientRect();
    return { elt, left: scrollDOM.getBoundingClientRect().left + width + blank };
  }),
];

/**
 * An edit that the page makes for the reader: no typing, which would open the completion, and a step of
 * its own to undo, not one with what was typed just before it (D171, D213).
 */
const PAGE_EDIT = {
  userEvent: "input",
  annotations: /* @__PURE__ */ isolateHistory.of("full"),
} as const;

export function createEditor(options: EditorOptions): Editor {
  const root = options.host.shadowRoot ?? options.host.attachShadow({ mode: "open" });
  // The element that holds this editor is the one whose `unstyled` attribute drops the default look.
  adoptStyles(root, {
    ...editorSheets(),
    unstyled: () => {
      const owner = options.host.getRootNode();
      return owner instanceof ShadowRoot && isUnstyled(owner.host);
    },
  });
  options.host.setAttribute("exportparts", EDITOR_PART_NAMES.join(", "));
  const parent = document.createElement("div");
  // The keys, for a screen reader.
  const described = `pg-keys-${Math.random().toString(36).slice(2)}`;
  const description = document.createElement("span");
  description.id = described;
  description.hidden = true;
  let t = options.text ?? createTranslator(resolveLanguage(options.host));
  let wanted: Keymap = options.keymap ?? "default";
  const on = (aid: EditorAid) => !options.disabled?.has(aid);
  /** Changed by `setPrefix` alone; where the code is, the state says (`readersCode`). */
  let layout = prefixLayout(options.prefix);
  /**
   * The fixed text after the code as the document ends with it: a line break, the terminator, the
   * text.
   */
  const tailText = options.fixed?.after
    ? suffixOf(options.fixed.after, options.fixed.terminator).slice(0, -1)
    : "";
  const tail = tailText.length;
  const describe = () => {
    description.textContent = [
      keysDescription(!!options.onKey, wanted, t, on),
      ...(options.fixed?.prelude && layout.end > layout.setupEnd ? [`${t("fixedBefore")}.`] : []),
      ...(tail ? [`${t("fixedAfter")}.`] : []),
    ].join(" ");
  };
  describe();
  root.append(description, parent);
  keepSlot(root);

  const access = new Compartment();
  const wrapping = new Compartment();
  // What a language switch changes: CodeMirror's phrases and the field's name.
  const phrases = new Compartment();
  const field = new Compartment();
  const fieldAttributes = () =>
    EditorView.contentAttributes.of({
      part: "editor-content",
      "aria-label":
        options.label ??
        (options.name ? t("editorLabelNamed", { name: options.name }) : t("editorLabel")),
      "aria-describedby": described,
    });
  const code = (state: EditorState) => {
    const { from, to } = readersCode(state);
    return state.sliceDoc(from, to);
  };
  /** The search is turned off, or its chunk did not load. */
  let noSearch = !on("search");
  const mark = historyMark();
  const own = ownEdits();
  const kept = keptPlace(options.host);
  // A class on the code itself: WebKit does not apply a rule on what is beside its slot to one made before.
  const drawn = options.host.querySelector(":scope > .pg-static");
  drawn?.classList.add("pg-behind");
  const view = new EditorView({
    parent,
    root,
    dispatchTransactions: (made, view) => view.update(upright(made)),
    state: EditorState.create({
      doc: layout.text + options.doc + tailText,
      extensions: [
        prefixExtension(layout, t, options.reserve === true, {
          // The wish alone: whether there is a prelude is the layout's, which may change.
          prelude: options.fixed?.prelude === true,
          tail,
          numbered: on("line-numbers"),
        }),
        // A control's key (`editor/keys.ts` says which keys a control may take), before the
        // editor's own keys and Vim's.
        Prec.highest(
          EditorView.domEventHandlers({
            keydown: (event) => {
              if (!options.onKey?.(event)) return false;
              event.preventDefault();
              return true;
            },
          }),
        ),
        escapeTooltip,
        scrollingGutters,
        on("active-line") ? [highlightActiveLineGutter(), highlightActiveLine()] : [],
        drawSelection(),
        turnMarks,
        undoHistory,
        on("closing-brackets") ? closeBrackets() : [],
        justTyped,
        syntaxExtension(options.syntax),
        options.highlighter ? textmate(options.highlighter, options.language) : [],
        // What the list says too, unless a server is about to say more.
        problemsExtension(
          (state) =>
            options.unavailable?.() === "hoverServerStarting"
              ? t("hoverServerStarting")
              : state.phrase("No problems"),
          on("problems"),
        ),
        access.of(accessExtension(options.readOnly ?? false)),
        wrapping.of(wrapExtension(options.wrap ?? false)),
        EditorView.editorAttributes.of({ part: "editor-view" }),
        phrases.of(EditorState.phrases.of(editorPhrases(t))),
        field.of(fieldAttributes()),
        keymap.of([
          ...(on("closing-brackets") ? closeBracketsKeymap : []),
          {
            // After completion's own Escape: the next Tab leaves the editor.
            key: "Escape",
            run: (view) => {
              simplifySelection(view);
              // Held until another key is pressed or focus leaves (A20), not for 2 s.
              view.setTabFocusMode(true);
              return true;
            },
          },
          {
            key: "Mod-i",
            run: (view) => {
              void hoverText(
                view,
                on("problems") ? problemsAtCursor(view.state) : "",
                () => t(options.unavailable?.() ?? "nothingYet"),
                () => t("hoverNothing"),
              ).then((text) => view.dispatch({ effects: EditorView.announce.of(text) }));
              return true;
            },
            preventDefault: true,
          },
          {
            key: "Mod-f",
            run: (view) => {
              // Without it the key is the browser's, which searches the page.
              if (noSearch) return false;
              void SEARCH.load().then(
                (open) => open(view),
                (error: unknown) => {
                  noSearch = true;
                  console.error("the search did not load, and its key is the browser's:", error);
                },
              );
              return true;
            },
          },
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        own.extension,
        EditorView.updateListener.of((u) => {
          const steps = u.transactions
            .map((tr) => ({ tr, crossed: mark.crossed(tr), whose: own.whose(tr) }))
            .filter(({ tr }) => tr.docChanged || noteOf(tr));
          if (steps.length === 0) return;
          const remote = steps.some(({ whose }) => whose === undefined);
          for (const { tr, crossed, whose } of remote ? [] : steps) {
            const changes: TextChange[] = [];
            const start = readersCode(tr.startState).from;
            tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
              changes.push({ from: from - start, to: to - start, insert: inserted.toString() });
            });
            options.onLocalChange?.({
              changes,
              text: code(tr.state),
              typed:
                tr.isUserEvent("input.type") ||
                tr.isUserEvent("input.paste") ||
                tr.isUserEvent("input.drop") ||
                tr.isUserEvent("delete"),
              // A command that does not name itself may be another history's undo (a shared text's).
              history: crossed || whose === "pressed",
              note: noteOf(tr),
            });
          }
          if (u.docChanged) options.onChange?.({ text: code(u.state), remote });
        }),
        EditorView.domEventHandlers({
          keydown: (event, view) => {
            if (event.key !== "Tab" && event.key !== "Escape" && event.key !== "Shift")
              view.setTabFocusMode(false);
          },
          blur: (_event, view) => {
            view.setTabFocusMode(false);
          },
        }),
        options.onFocus
          ? EditorView.domEventHandlers({
              focus: () => {
                options.onFocus?.();
              },
            })
          : [],
      ],
    }),
  });
  /**
   * Measures the lines before the next paint, by a read that needs them: until it measures, CodeMirror
   * guesses their heights, and line numbers laid out by the guess can make the box taller.
   */
  const measure = () => {
    view.requestMeasure();
    view.elementAtHeight(0);
  };
  /**
   * The lines the reader sees stay where the drawn code had them (D170). CodeMirror draws the lines near
   * the window and guesses the heights of the others, so the code above the window may take another
   * height than it had: the page scrolls by the difference, and what is drawn then is measured again.
   */
  let settled: number | undefined;
  const settle = () => {
    measure();
    if (!kept || !view.dom.isConnected) return;
    const { scroller, line, at } = kept;
    // Whoever scrolled since, as a page's `focus()` does, meant to; CodeMirror scrolls as it measures.
    if (settled !== undefined && scroller.scrollTop !== settled) return;
    const scroll = (top: number) => {
      scroller.scrollBy({ top, behavior: "instant" });
      measure();
    };
    const bottom = () => options.host.getBoundingClientRect().bottom;
    const off = () => {
      if (line < 0) return bottom() - at;
      const { doc } = view.state;
      const { from } = doc.line(
        Math.min(doc.lines, doc.lineAt(readersCode(view.state).from).number + line),
      );
      return (view.coordsAtPos(from)?.top ?? view.documentTop + view.lineBlockAt(from).top) - at;
    };
    // An editor out of sight is not measured: its end comes into sight for that.
    if (line < 0) scroll(bottom() - window.innerHeight / 2);
    for (let round = 0; round < 5 && Math.abs(off()) >= 1; round++) scroll(off());
    settled = scroller.scrollTop;
  };
  // At once, so that another editor made in the same task finds the page in place; and with what the
  // features add to a new editor.
  if (kept) settle();
  queueMicrotask(() => queueMicrotask(settle));
  const extend = extender((spec) => view.dispatch(spec));
  /** Changes of the code as a transaction's, for the document. Throws a RangeError for an invalid set. */
  const inDocument = (changes: readonly TextChange[]) => {
    const { from: start, to: end } = readersCode(view.state);
    checkChanges(changes, end - start);
    return changes.map(({ from, to, insert }) => ({ from: from + start, to: to + start, insert }));
  };
  const stopParts = exposeParts(view);

  const setTranslator = (next: Translator): void => {
    t = next;
    describe();
    view.dispatch({
      effects: [
        phrases.reconfigure(EditorState.phrases.of(editorPhrases(t))),
        field.reconfigure(fieldAttributes()),
      ],
    });
  };
  // Without a translator from the caller, follow the host's language and the page's catalogues.
  const follow = () => setTranslator(createTranslator(resolveLanguage(options.host)));
  const stopFollowing = options.text
    ? () => {}
    : (() => {
        const stopLanguage = watchLanguage(options.host, follow);
        const stopLocales = onLocales(follow);
        return () => {
          stopLanguage();
          stopLocales();
        };
      })();

  /** Where Vim's bindings are, once a keymap other than the default was asked for. */
  let keys: ReturnType<typeof extend> | undefined;
  const setKeymap = async (keymap: Keymap) => {
    wanted = keymap;
    describe();
    // Vim's bindings come first: they take keys in normal mode before the others.
    const extension = keymap === "vim" ? Prec.highest((await VIM.load())()) : [];
    if (wanted !== keymap) return;
    if (keys) keys.set(extension);
    else if (keymap !== "default") keys = extend(extension);
  };
  if (options.keymap === "vim") void setKeymap("vim");

  return {
    view,
    extend,
    setReadOnly: (readOnly) =>
      view.dispatch({ effects: access.reconfigure(accessExtension(readOnly)) }),
    setWrap: (wrap) => {
      view.dispatch({ effects: wrapping.reconfigure(wrapExtension(wrap)) });
      measure();
    },
    setHighlighter: (highlighter) => void extend(textmate(highlighter, options.language)),
    setPrefix: (prefix) => {
      const next = prefixLayout(prefix);
      if (next.text === layout.text) return;
      const old = layout;
      layout = next;
      const change =
        next.text.slice(next.usesEnd) === old.text.slice(old.usesEnd)
          ? { from: 0, to: old.usesEnd, insert: next.text.slice(0, next.usesEnd) }
          : { from: 0, to: old.end, insert: next.text };
      const doc = view.state.doc;
      view.dispatch({
        changes: change,
        // Text inserted where the cursor stands goes before it, so that it stays in the code.
        selection: view.state.selection.map(ChangeSet.of(change, doc.length), 1),
        effects: [setLayout.of(next)],
        annotations: [
          prefixChange.of(true),
          Transaction.remote.of(true),
          Transaction.addToHistory.of(false),
        ],
      });
      describe();
    },
    setKeymap,
    applyRemote: (changes) => {
      const made = inDocument(changes);
      if (made.length === 0) return;
      view.dispatch({
        changes: made,
        annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
      });
    },
    markHistory: () => mark.set(view.state),
    clearHistory: () => clearHistory((spec) => view.dispatch(spec)),
    history: {
      get undoable() {
        return undoDepth(view.state) > 0;
      },
      get redoable() {
        return redoDepth(view.state) > 0;
      },
      undo: () => void undo(view),
      redo: () => void redo(view),
    },
    applyLocal: (changes, note) => {
      const made = inDocument(changes);
      if (made.length === 0) return;
      view.dispatch({ changes: made, effects: noting(note), ...PAGE_EDIT });
    },
    selection: () => {
      const { from, to } = view.state.selection.main;
      const { from: start, to: end } = readersCode(view.state);
      const inCode = (at: number) => Math.min(end, Math.max(start, at)) - start;
      return { from: inCode(from), to: inCode(to) };
    },
    setText: (text, note) => {
      const changes = inDocument(diffText(code(view.state), text));
      if (changes.length > 0) view.dispatch({ changes, effects: noting(note), ...PAGE_EDIT });
    },
    readersCode: (state) => readersCode(state),
    text: () => code(view.state),
    insert: (text, at) => {
      if (view.state.readOnly) return false;
      const state = view.state;
      const { to: end } = readersCode(state);
      const spec =
        at === "end"
          ? {
              changes: { from: end, insert: text },
              selection: EditorSelection.cursor(end + text.length),
            }
          : state.replaceSelection(text);
      view.dispatch(spec, { ...PAGE_EDIT, scrollIntoView: true });
      return true;
    },
    focus: (at) => {
      const { from, to } = readersCode(view.state);
      if (at)
        view.dispatch({
          selection: EditorSelection.cursor(at === "end" ? to : from),
          scrollIntoView: true,
        });
      view.focus();
    },
    setTranslator,
    destroy: () => {
      stopFollowing();
      stopParts();
      view.destroy();
      drawn?.classList.remove("pg-behind");
      parent.remove();
      description.remove();
    },
  };
}
