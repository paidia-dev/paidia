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
 *   only. `setServer()` takes the extensions of `editor-lsp.ts` (the `full` rung, its own
 *   chunk), which make the editor a client of the model's session (D85): diagnostics, hover,
 *   completion and the rest. `@codemirror/lint` draws diagnostics with a `data:` image,
 *   which `img-src 'self'` refuses; the theme below draws a plain underline.
 * - **Read-only** is a compartment, reconfigured in place (`setReadOnly`): the selection,
 *   the scroll position and the history stay.
 * - **Remote changes** (`applyRemote`, D37) are transactions marked
 *   `Transaction.remote`, outside the undo history; the selection maps
 *   through them. `onLocalChange` reports every other change.
 */
import type { EditorExtensionsSource } from "../kernel/index.ts";
import {
  createTranslator,
  type MessageKey,
  onLocales,
  resolveLanguage,
  type Translator,
  watchLanguage,
} from "./i18n.ts";
import { editorPhrases } from "./editor/phrases.ts";
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  simplifySelection,
} from "@codemirror/commands";
import {
  bracketMatching,
  indentUnit,
  StreamLanguage,
  type StreamParser,
  syntaxHighlighting,
} from "@codemirror/language";
import {
  ChangeSet,
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  type Extension,
  Facet,
  Prec,
  StateEffect,
  StateField,
  type Text,
  Transaction,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  drawSelection,
  EditorView,
  highlightActiveLine,
  GutterMarker,
  gutter,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  WidgetType,
} from "@codemirror/view";
import { Tag, tagHighlighter } from "@lezer/highlight";
import type { RemovedLine } from "../data/diff-fence.ts";
import type { Marker } from "../data/fence.ts";
import type { Diagnostic, Position, Range } from "../protocol/index.ts";
import { checkChanges, diffText, type TextChange } from "./changes.ts";
import { type ExtensionSlot, extender } from "./editor/extend.ts";
import type { Highlighter, Token } from "./highlight.ts";
import { ROLES } from "./highlight.ts";
import { adoptStyles, sheetOf } from "./styles.ts";
import { fallback } from "./tokens.ts";
import { type Prefix, type PrefixLayout, prefixLayout } from "../data/prefix.ts";

export type { Diagnostic, Position, Range };

/** The offset of a position, clamped to the document. */
export function offsetOf(doc: Text, p: Position): number {
  if (p.line >= doc.lines) return doc.length;
  const line = doc.line(Math.max(0, p.line) + 1);
  return Math.min(line.from + Math.max(0, p.character), line.to);
}

/** The position of an offset. */
export function positionAt(doc: Text, offset: number): Position {
  const line = doc.lineAt(offset);
  return { line: line.number - 1, character: offset - line.from };
}

/** A layer of marks over document ranges, replaced as a whole by its effect. */
function markLayer(className: string) {
  const set = StateEffect.define<{ from: number; to: number }[]>();
  const mark = Decoration.mark({ class: className });
  const field = StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(marks, tr) {
      let next = marks.map(tr.changes);
      for (const effect of tr.effects)
        if (effect.is(set))
          next = Decoration.set(
            effect.value.filter((r) => r.to > r.from).map((r) => mark.range(r.from, r.to)),
            true,
          );
      return next;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
  return { set, field };
}

/** Ranges an output links to while it is hovered (`Editor.link`, D39). */
const linked = markLayer("pg-linked");
/** Ranges the page marks until it changes them (`Editor.mark`, D52). */
const marked = markLayer("pg-marked");

/** Unfolds or folds the prelude. */
const togglePrelude = StateEffect.define<boolean>();

/** The prefix changed in place (D92): its new layout. */
const setLayout = StateEffect.define<PrefixLayout>();

/** Marks the transaction that writes the new prefix: the one change the filter lets through. */
const prefixChange = Annotation.define<boolean>();

/** The prelude's first line: a button that unfolds it, or folds it again. */
class PreludeToggle extends WidgetType {
  readonly lines: number;
  readonly open: boolean;
  readonly t: Translator;
  constructor(lines: number, open: boolean, t: Translator) {
    super();
    this.t = t;
    this.lines = lines;
    this.open = open;
  }
  override eq(other: PreludeToggle): boolean {
    return other.lines === this.lines && other.open === this.open;
  }
  toDOM(view: EditorView): HTMLElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "pg-prelude-toggle";
    button.setAttribute("aria-expanded", String(this.open));
    button.textContent = `${this.open ? "▾" : "▸"} ${this.t("preludeToggle", { count: this.lines })}`;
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
 * The prefix in the editor (packages/data/prefix.ts, D49): read-only, the setup
 * hidden, the prelude and the documents of the cells this one builds on (D92) folded
 * behind one toggle, the cursor stepping over what is hidden, and line numbers
 * counted from the code. With `reserve`, the toggle's line is kept free until there is one.
 */
function prefixExtension(initial: PrefixLayout, t: Translator, reserve: boolean): Extension {
  const hidden = (state: EditorState, layout: PrefixLayout, open: boolean) => {
    const ranges = [];
    // A block replacement covers whole lines: up to the line break before the next part.
    if (layout.setupEnd > layout.usesEnd)
      ranges.push(Decoration.replace({ block: true }).range(layout.usesEnd, layout.setupEnd - 1));
    const hasUses = layout.usesEnd > 0;
    const hasPrelude = layout.end > layout.setupEnd;
    if (hasUses || hasPrelude) {
      // One toggle folds the used cells' documents (D92) and the prelude: it stands where the first is.
      const toggle = new PreludeToggle(layout.usesLines + layout.preludeLines, open, t);
      const folded = (from: number, to: number) => {
        for (let at = from; at < to; ) {
          const line = state.doc.lineAt(at);
          ranges.push(Decoration.line({ class: "pg-prelude-line" }).range(line.from));
          at = line.to + 1;
        }
      };
      if (open) {
        ranges.push(
          Decoration.widget({ widget: toggle, block: true, side: -1 }).range(
            hasUses ? 0 : layout.setupEnd,
          ),
        );
        folded(0, layout.usesEnd);
        folded(layout.setupEnd, layout.end);
      } else if (hasUses) {
        ranges.push(
          Decoration.replace({ widget: toggle, block: true }).range(0, layout.usesEnd - 1),
        );
        if (hasPrelude)
          ranges.push(Decoration.replace({ block: true }).range(layout.setupEnd, layout.end - 1));
      } else
        ranges.push(
          Decoration.replace({ widget: toggle, block: true }).range(
            layout.setupEnd,
            layout.end - 1,
          ),
        );
    } else if (reserve) {
      ranges.push(
        Decoration.widget({ widget: new ReserveLine(), block: true, side: -1 }).range(
          layout.setupEnd,
        ),
      );
    }
    return Decoration.set(ranges, true);
  };
  const folds = StateField.define<{
    layout: PrefixLayout;
    open: boolean;
    decorations: DecorationSet;
  }>({
    create: (state) => ({
      layout: initial,
      open: false,
      decorations: hidden(state, initial, false),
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
      if (changed) return { layout, open, decorations: hidden(tr.state, layout, open) };
      // Otherwise the prefix is unchanged, so its decorations keep their places.
      return value;
    },
    provide: (field) => [
      EditorView.decorations.from(field, (v) => v.decorations),
      EditorView.atomicRanges.of((view) => view.state.field(field).decorations),
    ],
  });
  const layoutOf = (state: EditorState) => state.field(folds).layout;
  return [
    folds,
    // The prefix is not the reader's. A change within it is dropped; one that
    // reaches from it into the code (select all, then type) is cut to start
    // where the code starts, keeping what it inserts, the cursor after it.
    EditorState.transactionFilter.of((tr) => {
      if (tr.annotation(prefixChange)) return tr;
      const layout = layoutOf(tr.startState);
      let touches = false;
      tr.changes.iterChangedRanges((fromA) => {
        if (fromA < layout.end) touches = true;
      });
      if (!touches) return tr;
      const changes: { from: number; to: number; insert: Text }[] = [];
      tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
        if (toA <= layout.end && fromA < layout.end) return;
        const from = Math.max(fromA, layout.end);
        changes.push({ from, to: toA, insert: inserted });
      });
      const set = ChangeSet.of(changes, tr.startState.doc.length);
      const head = Math.max(tr.startState.selection.main.head, layout.end);
      return {
        changes: set,
        selection: EditorSelection.single(set.mapPos(head, 1)),
        effects: tr.effects,
        scrollIntoView: tr.scrollIntoView,
      };
    }),
    lineNumbers({
      formatNumber: (n, state) => {
        const { layout } = state.field(folds);
        const lines = layout.usesLines + layout.setupLines + layout.preludeLines;
        return n > lines ? String(n - lines) : "";
      },
    }),
    // Select all selects the reader's code: a selection over the hidden lines
    // would let the browser's own editing reach them.
    keymap.of([
      {
        key: "Mod-a",
        run: (view) => {
          view.dispatch({
            selection: EditorSelection.single(layoutOf(view.state).end, view.state.doc.length),
            userEvent: "select",
          });
          return true;
        },
      },
    ]),
  ];
}

type GrammarState = ReturnType<Highlighter["tokenizeLine"]>["state"];

/** One Lezer tag per role and font style, so that CodeMirror's highlighter gives the same classes as `toHtml`. */
const TAGS = Object.fromEntries(
  [...ROLES, "italic", "bold", "underline"].map((role) => [`pg-t-${role}`, Tag.define()]),
) as Record<string, Tag>;

interface LineState {
  /** The grammar's state at the start of the current line. */
  state: GrammarState;
  /** The current line's tokens and the state after it, once tokenized. */
  tokens: Token[];
  after: GrammarState;
}

/** A CodeMirror language from a TextMate grammar (docs/plan.md D9). */
export function textmate(highlighter: Highlighter, language: string): Extension {
  const parser: StreamParser<LineState> = {
    name: language,
    startState: () => ({ state: undefined, tokens: [], after: undefined }),
    copyState: (s) => ({ state: s.state, tokens: s.tokens, after: s.after }),
    token(stream, s) {
      if (stream.sol()) {
        const result = highlighter.tokenizeLine(language, stream.string, s.state);
        s.tokens = result.tokens;
        s.after = result.state;
      }
      const token = s.tokens.find((t) => t.from <= stream.pos && t.to > stream.pos);
      stream.pos = token ? token.to : stream.string.length;
      if (stream.eol()) s.state = s.after;
      const classes = token?.classes.split(" ").filter((c) => c in TAGS) ?? [];
      return classes.length > 0 ? classes.join(" ") : null;
    },
    blankLine(s) {
      s.state = highlighter.tokenizeLine(language, "", s.state).state;
    },
    tokenTable: TAGS,
  };
  return [
    StreamLanguage.define(parser),
    syntaxHighlighting(
      tagHighlighter(Object.entries(TAGS).map(([cls, tag]) => ({ tag, class: cls }))),
    ),
  ];
}

/** A token: the site's `--pg-*`, else playground.css's default, else the plain one (tokens.ts). */
const v = fallback;

/**
 * What the editor needs whatever the page styles (docs/plan.md D76): it is a
 * block, and its screen-reader text is hidden.
 */
export const EDITOR_REQUIRED_CSS = `
:host { display: block; }
:host([hidden]) { display: none; }
.pg-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%);
  white-space: nowrap; }
`;

/**
 * The editor's default look, in the shadow root, on the page's design tokens.
 * Its own classes sit in the cascade layer `paidia`, like the rest of
 * the default look. CodeMirror's base theme is not in a layer, so the rules
 * that must outrank it are not either: they are `.cm-editor .cm-x`, the
 * specificity of its own, and a sheet a page adds comes later and wins ties.
 *
 * The geometry is tokens, so that a page can match a static code block line for line (D65). The
 * current line's number is in full colour: a tint mixed from a faded colour would fade with it.
 * A coarse pointer gets 16 px at least: iOS zooms in on focus into text under that. Tooltips
 * (hover, diagnostics, completion) are on the page's tokens, so that a host can match its own
 * (D66). The sheet holds no comments: it is shipped as it is written.
 */
export const EDITOR_CSS = `
@layer paidia {
.pg-inlay-hint { color: ${v("muted")}; font-style: italic; }
${ROLES.map((r) => `.pg-t-${r} { color: ${v(`token-${r}`)}; }`).join("\n")}
.pg-t-italic { font-style: italic; }
.pg-t-bold { font-weight: 700; }
.pg-t-underline { text-decoration: underline; }
.pg-t-type { color: ${v("token-type")}; }
.pg-t-variable { color: ${v("token-variable")}; }
}
.cm-editor { color: ${v("fg")}; background: ${v("editor-bg")};
  border: ${v("editor-border")}; border-radius: ${v("editor-radius")}; }
.cm-editor .cm-scroller { font-family: ${v("font-mono")}; font-size: ${v("font-size-code")};
  line-height: ${v("line-height")}; }
.cm-editor .cm-content { padding-block: ${v("editor-padding-block")}; caret-color: currentColor; }
.cm-editor .cm-line { padding-inline: ${v("editor-padding-inline")}; }
.cm-editor .cm-gutters { display: ${v("editor-gutters")}; background: transparent; border: none;
  color: inherit; }
.cm-editor .cm-gutter .cm-gutterElement { padding: 0 0 0 ${v("pad")}; min-width: 0; }
.cm-editor .cm-gutter .cm-gutterElement:not(.cm-activeLineGutter) { color: ${v("gutter")}; }
@media (pointer: coarse) {
  .cm-editor .cm-scroller { font-size: max(16px, ${v("font-size-code")}); } }
.cm-editor.cm-focused { outline: 2px solid ${v("focus")}; outline-offset: -2px; }
.cm-editor .cm-activeLine, .cm-editor .cm-activeLineGutter { background: ${v("active-line")}; }
.cm-editor .cm-cursor { border-left-color: currentColor; }
.cm-editor .cm-selectionBackground,
.cm-editor.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground {
  background: ${v("selection")}; }
.cm-editor .pg-prelude-toggle, .cm-editor .pg-prelude-reserve { font: inherit; font-size: ${v("font-size-ui")}; color: ${v("muted")};
  background: none; border: none; padding: 0; cursor: pointer; }
.cm-editor .pg-prelude-reserve { visibility: hidden; }
.cm-editor .pg-prelude-toggle:hover { color: ${v("fg")}; }
.cm-editor .pg-prelude-toggle:focus-visible { outline: 2px solid ${v("focus")}; outline-offset: 2px; }
.cm-editor .pg-prelude-line { opacity: 0.7; }
.cm-editor .pg-marked { background: ${v("marked")}; border-radius: ${v("radius-small")}; }
.cm-editor .pg-linked { background: ${v("linked")}; border-radius: ${v("radius-small")}; }
.cm-editor .pg-highlight-read { background: ${v("highlight-read")}; border-radius: ${v("radius-small")}; }
.cm-editor .pg-highlight-write { background: ${v("highlight-write")}; border-radius: ${v("radius-small")}; }
.cm-editor .cm-foldPlaceholder { color: ${v("muted")}; background: ${v("hover")}; border: none;
  border-radius: ${v("radius-small")}; padding: 0 4px; }
.cm-editor .pg-rename-input { font: inherit; color: inherit; background: transparent; margin: 2px;
  border: 1px solid ${v("border")}; border-radius: ${v("radius-small")}; padding: 2px 6px; }
.cm-editor .pg-list { list-style: none; margin: 0; padding: 2px; max-height: 12em; overflow: auto;
  font-family: ${v("tooltip-font")}; outline: none; }
.cm-editor .pg-list:focus-visible { outline: 2px solid ${v("focus")}; outline-offset: -2px; }
.cm-editor .pg-list li { padding: 2px 8px; cursor: pointer; white-space: pre; }
.cm-editor .pg-list li[aria-selected="true"] { background: ${v("selection")}; }
.cm-editor .cm-lintRange-error, .cm-editor .cm-lintRange-warning,
.cm-editor .cm-lintRange-info, .cm-editor .cm-lintRange-hint {
  background-image: none !important; text-decoration: underline wavy; text-underline-offset: 3px; }
.cm-editor .cm-lintRange-error { text-decoration-color: ${v("error")}; }
.cm-editor .cm-lintRange-warning { text-decoration-color: ${v("warning")}; }
.cm-editor .cm-lintRange-info, .cm-editor .cm-lintRange-hint {
  text-decoration-color: ${v("info")}; }
.cm-editor .cm-tooltip { color: ${v("tooltip-fg")}; background: ${v("tooltip-bg")};
  border: ${v("tooltip-border")}; border-radius: ${v("tooltip-radius")};
  font-size: ${v("font-size-ui")}; overflow: hidden; }
.cm-editor .cm-tooltip-section:not(:first-child) { border-top: 1px solid ${v("border")}; }
.cm-editor .cm-tooltip-hover, .cm-editor .cm-tooltip-lint,
.cm-editor .cm-completionInfo, .cm-editor .cm-lsp-signature-tooltip {
  font-family: ${v("tooltip-font")}; }
.cm-editor .cm-tooltip :is(code, pre), .cm-editor .cm-tooltip-autocomplete > ul {
  font-family: ${v("font-mono")}; }
.cm-editor .cm-tooltip-autocomplete ul li[aria-selected] { background: ${v("selection")};
  color: ${v("tooltip-fg")}; }
.cm-editor .cm-diagnostic-error { border-left-color: ${v("error")}; }
.cm-editor .cm-diagnostic-warning { border-left-color: ${v("warning")}; }
.cm-editor .cm-diagnostic-info, .cm-editor .cm-diagnostic-hint {
  border-left-color: ${v("info")}; }
`;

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
  sheets ??= { required: sheetOf(EDITOR_REQUIRED_CSS), defaults: sheetOf(EDITOR_CSS) };
  return sheets;
}

export interface EditorOptions {
  /** The element whose shadow root holds the editor (created when it has none). */
  host: HTMLElement;
  /** The reader's code. */
  doc: string;
  /** Text before the code that the package sees, not the reader's (D49). */
  prefix?: Prefix;
  /**
   * Keep the line the prelude's toggle takes free while there is none, so that a toggle that
   * appears later moves nothing (a cell with `depends-on`, D92, D106).
   */
  reserve?: boolean;
  /** The package's highlighting: its highlighter and grammar name. */
  highlighter: Highlighter;
  language: string;
  indent?: string;
  readOnly?: boolean;
  /** Ctrl/⌘+Enter; `event` is the key press (D115: the reader's action). */
  onRun?: (event: KeyboardEvent | undefined) => void;
  /** After each update that changed the code; `remote` when only remote changes did. */
  onChange?: (text: string, remote: boolean) => void;
  /** The prefix changed in place (`setPrefix`): the offset in the document where the code starts now. */
  onPrefix?: (codeStart: number) => void;
  /**
   * Each local transaction that changed the code: its changes, against the
   * code before it (offsets in the code, not the document), and the code after it. `typed`: the
   * reader's own typing, pasting or deleting (not undo, redo, a format, a completion or a fix).
   */
  onLocalChange?: (changes: TextChange[], text: string, typed: boolean) => void;
  /** The document position under the pointer, as it moves; `null` when it leaves. */
  onHover?: (position: Position | null) => void;
  /** The editor takes focus. */
  onFocus?: () => void;
  /** Accessible name, the site's own text. */
  label?: string;
  /** The language's name: without a `label` the editor is called after it, in the reader's language. */
  name?: string;
  /** Key bindings: CodeMirror's (default), or Vim's, loaded on first use. */
  keymap?: Keymap;
  /**
   * Characters of a word besides letters, digits and `_` (the manifest's
   * `editor.wordChars`): completion filters by the word at the cursor.
   */
  wordChars?: string;
  /** Editor features to leave out (`disable`): the server's ones, and the editor's own marks of them. */
  disable?: readonly EditorFeature[];
  /**
   * CodeMirror extensions of the site (D124), added after the editor's own so that its keys and
   * marks keep their precedence.
   */
  extensions?: readonly unknown[];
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

/** What `disable` may name (docs/plan.md D69). `semantic-tokens` keeps the grammar's colours. */
export type EditorFeature =
  | "semantic-tokens"
  | "signature-help"
  | "inlay-hints"
  | "completion"
  | "hover";

export const EDITOR_FEATURES: readonly EditorFeature[] = [
  "semantic-tokens",
  "signature-help",
  "inlay-hints",
  "completion",
  "hover",
];

/**
 * What the `full` rung adds (D114): the extensions of a language-server client, given where
 * the reader's code starts (it moves with the prefix) and the features `disable` names.
 */
export type ServerExtensions = (
  codeStart: number,
  disable: ReadonlySet<EditorFeature>,
) => Extension;

/** Reads the hover at the cursor as text for a screen reader; the language-server extensions provide it. */
export const hoverReader = Facet.define<
  (view: EditorView) => Promise<string | null>,
  ((view: EditorView) => Promise<string | null>) | undefined
>({
  combine: (values) => values[0],
});

/** A diagnostic as the editor keeps it: offsets in the document. */
export interface ShownDiagnostic {
  from: number;
  to: number;
  severity: "error" | "warning" | "info" | "hint";
  message: string;
  source?: string;
}

/** The diagnostics the editor shows now; the language-server extensions set them (`reportDiagnostics`). */
export const reportDiagnostics = StateEffect.define<readonly ShownDiagnostic[]>();

const reported = StateField.define<readonly ShownDiagnostic[]>({
  create: () => [],
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(reportDiagnostics)) return effect.value;
    if (!tr.docChanged || value.length === 0) return value;
    return value.map((d) => ({
      ...d,
      from: tr.changes.mapPos(d.from, 1),
      to: tr.changes.mapPos(d.to, -1),
    }));
  },
});

/**
 * What the model needs of an editor (D114): the interface a site's own editor implements
 * (`attach(host, { editor })`); the built-in one is `createEditor`. An adapter that has no
 * language server takes `setServer()` and does nothing with it.
 */
export interface EditorAdapter {
  /**
   * Adds CodeMirror configuration after the editor's own, in a slot of its own that `set()`
   * replaces and `remove()` empties in place (D138). The model extends each feature's editor
   * part into it, at every mount. An editor that is not CodeMirror leaves this out (`plain`).
   */
  extend?(extension: Extension): ExtensionSlot;
  /**
   * Makes the editor a client of a language server (the `full` rung, `editor-lsp.ts`, D85):
   * the extensions that link it to the model's session, or `null` to disconnect it. The
   * session owns the document on the server; the editor tells it the text and draws what it
   * answers.
   */
  setServer(extensions: ServerExtensions | null): void;
  /** Allows or refuses the reader's edits, in place: the selection, scroll and history stay. */
  setReadOnly(readOnly: boolean): void;
  /** Switches the key bindings; Vim's load on first use. */
  setKeymap(keymap: Keymap): Promise<void>;
  /**
   * Applies another writer's changes, against the current code: no undo
   * entry and no `onLocalChange`. Throws a RangeError for an invalid set.
   */
  applyRemote(changes: readonly TextChange[]): void;
  /** Applies changes as the reader's own typing: an undo entry, `onLocalChange`. */
  applyLocal(changes: readonly TextChange[]): void;
  /** The selection in the code, as offsets into it (clamped to the code). */
  selection(): { from: number; to: number };
  /** Replaces the code as a local change (Reset): one undo entry, `onLocalChange`. */
  setText(text: string): void;
  /** Lines of the document before the code (D49); 0 without a prefix. */
  readonly prefixLines: number;
  /**
   * Replaces the prefix in place (D92): one transaction outside the undo history, so the
   * reader's history, selection, scroll and the fold stay. The code must be the same.
   */
  setPrefix(prefix: Prefix): void;
  /**
   * Marks ranges an output links to (none clears them); with `scroll`,
   * scrolls the first into view.
   */
  link(ranges: readonly Range[], scroll?: boolean): void;
  /** Marks ranges until the next call (none clears them), as `link` does but kept (D52). */
  mark(ranges: readonly Range[], scroll?: boolean): void;
  /**
   * Draws marks, bands and deleted lines over the code, in a gutter of their own (D90): each part
   * given replaces what was drawn of its kind, the others stay as the reader's edits moved them;
   * `null` takes them all away. An editor that draws none leaves this out (`plain`).
   */
  decorate?(decorations: EditorDecorations | null): void;
  /** The reader's code, without the prefix. */
  text(): string;
  /** The diagnostics the server gave last, mapped over edits since, in document positions. */
  diagnostics(): Diagnostic[];
  /** Calls `listener` each time the server gives new diagnostics; returns the unsubscribe. */
  onDiagnostics(listener: (diagnostics: Diagnostic[]) => void): () => void;
  /**
   * Inserts text as the reader's own typing (one undo entry, `onLocalChange`),
   * at the end of the code or at the cursor; false in a read-only editor.
   */
  insert(text: string, at: "end" | "cursor"): boolean;
  /** Takes focus, the cursor moved to the start or end of the code if asked. */
  focus(at?: "start" | "end"): void;
  /** Says the editor's own words (its name, its keys, CodeMirror's phrases) in another translator's language. */
  setTranslator(t: Translator): void;
  destroy(): void;
}

/** Makes an editor in `options.host` (what `attach(host, { editor })` takes). */
export type EditorFactory = (options: EditorOptions) => EditorAdapter;

/** The built-in editor: CodeMirror, whose view a host may use. */
export interface Editor extends EditorAdapter {
  readonly view: EditorView;
  extend(extension: Extension): ExtensionSlot;
}

/** What a screen reader hears about the editor's keys: Tab indents, and does not trap (D61). */
function keysDescription(run: boolean, t: Translator): string {
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? t("modCommand") : t("modControl");
  return [t("keysIndent"), t("keysType", { mod }), ...(run ? [t("keysRun", { mod })] : [])].join(
    " ",
  );
}

/** The language server's hover at the cursor, as plain text for a screen reader. */
async function hoverText(view: EditorView, unavailable: () => string): Promise<string> {
  const read = view.state.facet(hoverReader);
  if (!read) return unavailable();
  return (await read(view).catch(() => null)) ?? "Nothing to say here.";
}

const SEVERITY = { error: 1, warning: 2, info: 3, hint: 4 } as const;

/** The diagnostics the editor shows, as LSP gives them, in document positions. */
function diagnosticsIn(state: EditorState): Diagnostic[] {
  return state.field(reported).map((d) => ({
    range: { start: positionAt(state.doc, d.from), end: positionAt(state.doc, d.to) },
    severity: SEVERITY[d.severity],
    message: d.message,
    ...(d.source ? { source: d.source } : {}),
  }));
}

/** Read-only, as CodeMirror and as a screen reader know it. */
const accessExtension = (readOnly: boolean): Extension =>
  readOnly
    ? [EditorState.readOnly.of(true), EditorView.contentAttributes.of({ "aria-readonly": "true" })]
    : [];

/**
 * The site's CodeMirror extensions, then the playground's own (D124): nothing, and no more code,
 * unless one is given.
 */
export const siteExtensions = (
  own: EditorExtensionsSource | undefined,
  site: readonly unknown[],
) =>
  own === undefined && site.length === 0
    ? []
    : import("./editor-extensions.ts").then((m) => m.resolveEditorExtensions(own, site));

export function createEditor(options: EditorOptions): Editor {
  const root = options.host.shadowRoot ?? options.host.attachShadow({ mode: "open" });
  // The element that holds this editor is the one whose `unstyled` attribute drops the default look.
  adoptStyles(root, {
    ...editorSheets(),
    unstyled: () => {
      const owner = options.host.getRootNode();
      return owner instanceof ShadowRoot && owner.host.hasAttribute("unstyled");
    },
  });
  options.host.setAttribute("exportparts", EDITOR_PART_NAMES.join(", "));
  const parent = document.createElement("div");
  // The keys, for a screen reader; and where Control+I says the hover.
  const described = `pg-keys-${Math.random().toString(36).slice(2)}`;
  const description = document.createElement("span");
  description.id = described;
  description.hidden = true;
  let t = options.text ?? createTranslator(resolveLanguage(options.host));
  description.textContent = keysDescription(!!options.onRun, t);
  const said = document.createElement("div");
  said.className = "pg-sr";
  said.setAttribute("aria-live", "polite");
  root.append(description, said, parent);

  const lsp = new Compartment();
  const marking = new Compartment();
  const access = new Compartment();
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
  const disabled = new Set<EditorFeature>(options.disable ?? []);
  const keys = new Compartment();
  const diagnosticListeners = new Set<(diagnostics: Diagnostic[]) => void>();
  let layout = prefixLayout(options.prefix);
  let start = layout.end;
  let server: ServerExtensions | undefined;
  const code = (doc: Text) => doc.sliceString(start);
  /** The last key pressed here: Mod+Enter's run passes it as the reader's action (D115). */
  let lastKey: KeyboardEvent | undefined;
  const view = new EditorView({
    parent,
    root,
    state: EditorState.create({
      doc: layout.text + options.doc,
      extensions: [
        prefixExtension(layout, t, options.reserve === true),
        Prec.highest(
          EditorView.domEventHandlers({
            keydown: (event) => {
              lastKey = event;
              return false;
            },
          }),
        ),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        drawSelection(),
        history(),
        bracketMatching(),
        closeBrackets(),
        autocompletion(),
        indentUnit.of(options.indent ?? "  "),
        options.wordChars
          ? EditorState.languageData.of(() => [{ wordChars: options.wordChars }])
          : [],
        textmate(options.highlighter, options.language),
        reported,
        access.of(accessExtension(options.readOnly ?? false)),
        EditorView.editorAttributes.of({ part: "editor-view" }),
        phrases.of(EditorState.phrases.of(editorPhrases(t))),
        field.of(fieldAttributes()),
        keymap.of([
          ...(options.onRun
            ? [
                {
                  key: "Mod-Enter",
                  run: () => {
                    options.onRun?.(lastKey);
                    return true;
                  },
                  preventDefault: true,
                },
              ]
            : []),
          ...closeBracketsKeymap,
          ...completionKeymap,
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
              void hoverText(view, () => t(options.unavailable?.() ?? "nothingYet")).then(
                (text) => {
                  said.textContent = "";
                  said.textContent = text;
                },
              );
              return true;
            },
            preventDefault: true,
          },
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((u) => {
          if (
            diagnosticListeners.size > 0 &&
            u.transactions.some((tr) => tr.effects.some((e) => e.is(reportDiagnostics)))
          ) {
            const now = diagnosticsIn(u.state);
            for (const listener of diagnosticListeners) listener(now);
          }
          if (!u.docChanged) return;
          let remote = true;
          for (const tr of u.transactions) {
            if (!tr.docChanged || tr.annotation(Transaction.remote)) continue;
            remote = false;
            if (!options.onLocalChange) continue;
            const changes: TextChange[] = [];
            tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
              changes.push({ from: from - start, to: to - start, insert: inserted.toString() });
            });
            options.onLocalChange(
              changes,
              code(tr.newDoc),
              tr.isUserEvent("input.type") ||
                tr.isUserEvent("input.paste") ||
                tr.isUserEvent("input.drop") ||
                tr.isUserEvent("delete"),
            );
          }
          options.onChange?.(code(u.state.doc), remote);
        }),
        lsp.of([]),
        marking.of([]),
        keys.of([]),
        linked.field,
        marked.field,
        options.onHover
          ? EditorView.domEventHandlers({
              mousemove: (event, view) => {
                const at = view.posAtCoords({ x: event.clientX, y: event.clientY });
                options.onHover?.(at === null ? null : positionAt(view.state.doc, at));
              },
              mouseleave: () => {
                options.onHover?.(null);
              },
            })
          : [],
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
        (options.extensions ?? []) as Extension[],
      ],
    }),
  });
  const stopParts = exposeParts(view);

  const setTranslator = (next: Translator): void => {
    t = next;
    description.textContent = keysDescription(!!options.onRun, t);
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

  /** Replaces a mark layer's ranges; scrolls the first into view without taking focus. */
  const setMarks = (set: typeof linked.set, ranges: readonly Range[], scroll: boolean): void => {
    const doc = view.state.doc;
    const marks = ranges
      .map((r) => ({ from: offsetOf(doc, r.start), to: offsetOf(doc, r.end) }))
      .map((r) => (r.from <= r.to ? r : { from: r.to, to: r.from }));
    const first = marks[0];
    view.dispatch({
      effects: [
        set.of(marks),
        ...(scroll && first ? [EditorView.scrollIntoView(first.from, { y: "nearest" })] : []),
      ],
    });
  };

  // The marks' module is a chunk of its own, fetched when something is to be drawn (D90).
  let drawn: EditorDecorations | null = null;
  let marks: ReturnType<typeof import("./editor/markers.ts").createMarks> | undefined;
  let gone = false;
  const decorate = (decorations: EditorDecorations | null): void => {
    drawn = decorations;
    void import("./editor/markers.ts").then((m) => {
      if (gone) return;
      marks ??= m.createMarks(
        { StateEffect, StateField, Decoration, EditorView, GutterMarker, gutter, WidgetType },
        { view, slot: marking, start: () => start, t, v },
      );
      marks.draw(drawn);
    });
  };

  let wanted: Keymap = "default";
  const setKeymap = async (keymap: Keymap) => {
    wanted = keymap;
    // Vim's bindings come first: they take keys in normal mode before the others.
    const extension =
      keymap === "vim" ? Prec.highest((await import("@replit/codemirror-vim")).vim()) : [];
    if (wanted === keymap) view.dispatch({ effects: keys.reconfigure(extension) });
  };
  if (options.keymap === "vim") void setKeymap("vim");

  return {
    view,
    extend: extender((spec) => view.dispatch(spec)),
    setServer: (next) => {
      server = next ?? undefined;
      view.dispatch({
        effects: [
          lsp.reconfigure(server ? server(start, disabled) : []),
          // Without a server there are no diagnostics to show.
          ...(server ? [] : [reportDiagnostics.of([])]),
        ],
      });
    },
    setReadOnly: (readOnly) =>
      view.dispatch({ effects: access.reconfigure(accessExtension(readOnly)) }),
    setPrefix: (prefix) => {
      const next = prefixLayout(prefix);
      if (next.text === layout.text) return;
      const old = layout;
      layout = next;
      start = next.end;
      const change =
        next.text.slice(next.usesEnd) === old.text.slice(old.usesEnd)
          ? { from: 0, to: old.usesEnd, insert: next.text.slice(0, next.usesEnd) }
          : { from: 0, to: old.end, insert: next.text };
      const doc = view.state.doc;
      view.dispatch({
        changes: change,
        // Text inserted where the cursor stands goes before it, so that it stays in the code.
        selection: view.state.selection.map(ChangeSet.of(change, doc.length), 1),
        effects: [
          setLayout.of(next),
          ...(server ? [lsp.reconfigure(server(start, disabled))] : []),
        ],
        annotations: [
          prefixChange.of(true),
          Transaction.remote.of(true),
          Transaction.addToHistory.of(false),
        ],
      });
      options.onPrefix?.(start);
    },
    setKeymap,
    applyRemote: (changes) => {
      checkChanges(changes, view.state.doc.length - start);
      if (changes.length === 0) return;
      view.dispatch({
        changes: changes.map(({ from, to, insert }) => ({
          from: from + start,
          to: to + start,
          insert,
        })),
        annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
      });
    },
    applyLocal: (changes) => {
      checkChanges(changes, view.state.doc.length - start);
      if (changes.length === 0) return;
      view.dispatch({
        changes: changes.map(({ from, to, insert }) => ({
          from: from + start,
          to: to + start,
          insert,
        })),
        userEvent: "input.type",
      });
    },
    selection: () => {
      const { from, to } = view.state.selection.main;
      return { from: Math.max(0, from - start), to: Math.max(0, to - start) };
    },
    setText: (text) => {
      const changes = diffText(code(view.state.doc), text);
      if (changes.length > 0)
        view.dispatch({
          changes: changes.map(({ from, to, insert }) => ({
            from: from + start,
            to: to + start,
            insert,
          })),
        });
    },
    get prefixLines() {
      return layout.usesLines + layout.setupLines + layout.preludeLines;
    },
    decorate,
    link: (ranges, scroll = false) => setMarks(linked.set, ranges, scroll),
    mark: (ranges, scroll = false) => setMarks(marked.set, ranges, scroll),
    text: () => code(view.state.doc),
    diagnostics: () => diagnosticsIn(view.state),
    onDiagnostics: (listener) => {
      diagnosticListeners.add(listener);
      return () => diagnosticListeners.delete(listener);
    },
    insert: (text, at) => {
      if (view.state.readOnly) return false;
      const state = view.state;
      const spec =
        at === "end"
          ? {
              changes: { from: state.doc.length, insert: text },
              selection: EditorSelection.cursor(state.doc.length + text.length),
            }
          : state.replaceSelection(text);
      view.dispatch(spec, { userEvent: "input.type", scrollIntoView: true });
      return true;
    },
    focus: (at) => {
      if (at)
        view.dispatch({
          selection: EditorSelection.cursor(at === "end" ? view.state.doc.length : start),
          scrollIntoView: true,
        });
      view.focus();
    },
    setTranslator,
    destroy: () => {
      gone = true;
      stopFollowing();
      stopParts();
      view.destroy();
      parent.remove();
      description.remove();
      said.remove();
    },
  };
}
