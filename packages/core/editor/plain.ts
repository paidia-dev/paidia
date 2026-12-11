/**
 * The `plain` rung of the editor ladder (docs/plan.md D120): a labelled `<textarea>` in the
 * code's box, behind the same `EditorAdapter` as CodeMirror (D114). A chunk of its own: no
 * CodeMirror, no highlighter and no language server come with it.
 *
 * - **The browser's own field**: touch, spelling (off), screen readers, input methods and the
 *   undo stack are the browser's. Nothing is coloured while typing.
 * - **Keys.** Ctrl/⌘+Enter runs (the key press is the reader's action, D115). Tab indents (a
 *   selection of lines indents each); Escape, then Tab, leaves the field, as CodeMirror's tab
 *   focus mode does, and the field's description says so.
 * - **Read-only** is `readonly` on the field, changed in place (the selection stays).
 * - **Nothing shifts the code (D106)**: the field takes the static `<pre>`'s font, line height
 *   and padding from the same tokens, and grows with the reader's lines.
 * - What a textarea cannot show is left out: the hidden parts of a cell (`prefix`), marks and
 *   links, diagnostics. `prefixLines` is 0 and those calls do nothing.
 * - **Edits** the reader types, pastes or drops are typed input; undo and redo are not (the
 *   same split as CodeMirror's `input.type` events). A site's calls (`applyLocal`, `insert`,
 *   `setText`) set the value directly: the browser may drop its undo steps then.
 */
import { checkChanges, diffText, type TextChange } from "../changes.ts";
import type { EditorAdapter, EditorOptions } from "../editor.ts";
import {
  createTranslator,
  onLocales,
  resolveLanguage,
  type Translator,
  watchLanguage,
} from "../i18n.ts";
import { adoptStyles, sheetOf } from "../styles.ts";

/** What the plain field needs of the options: CodeMirror's `highlighter` and `language` it does not. */
export type PlainOptions = Omit<EditorOptions, "highlighter" | "language">;

export interface PlainEditor extends EditorAdapter {
  readonly field: HTMLTextAreaElement;
}

/**
 * A design token: the page's, the default's (set on `.pg`), a theme's, then a plain value for a
 * field attached outside any `.pg`. (`tokens.ts` has the full table; it would make a chunk of
 * its own here, so the few this field reads carry their plain values.)
 */
const v = (name: string, plain: string) =>
  `var(--pg-${name}, var(--pgd-${name}, var(--pgt-${name}, ${plain})))`;

const REQUIRED_CSS = `
:host { display: block; }
:host([hidden]) { display: none; }
`;

/** The same geometry as `.pg-static` (playground.css), so that the box keeps its size on the swap. */
const CSS = `
textarea { display: block; box-sizing: border-box; inline-size: 100%; min-inline-size: 0; margin: 0;
  resize: none; overflow-x: auto; overflow-y: hidden; direction: ltr; unicode-bidi: isolate;
  white-space: pre-wrap; overflow-wrap: normal; tab-size: 8;
  color: ${v("fg", "inherit")}; background: ${v("editor-bg", "transparent")}; border: ${v("editor-border", "none")};
  border-radius: ${v("editor-radius", "0")}; padding: ${v("editor-padding-block", "12px")} ${v("pad", "16px")};
  font: inherit; font-family: ${v("font-mono", "ui-monospace, monospace")}; font-size: ${v("font-size-code", "0.9em")};
  line-height: ${v("line-height", "1.5")}; caret-color: currentColor; }
textarea:focus-visible { outline: 2px solid ${v("focus", "Highlight")}; outline-offset: -2px; }
textarea::selection { background: ${v("selection", "Highlight")}; }
@media (pointer: coarse) {
  /* iOS zooms in on focus into text under 16 px. */
  textarea { font-size: max(16px, ${v("font-size-code", "0.9em")}); } }
`;

const PARTS = "editor-view editor-scroller editor-content";

/** The words the field's description says, for a screen reader: what Tab and the run key do. */
function keysOf(run: boolean, t: Translator): string {
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? t("modCommand") : t("modControl");
  return [t("keysIndent"), ...(run ? [t("keysRun", { mod })] : [])].join(" ");
}

/** Replaces `from`–`to` of the field's text, as typing would (an undo step) where the browser lets it. */
function typeInto(field: HTMLTextAreaElement, from: number, to: number, insert: string): void {
  field.setSelectionRange(from, to);
  if (insert !== "" && document.execCommand("insertText", false, insert)) return;
  field.setRangeText(insert, from, to, "end");
  field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
}

export function createPlainEditor(options: PlainOptions): PlainEditor {
  const root = options.host.shadowRoot ?? options.host.attachShadow({ mode: "open" });
  adoptStyles(root, {
    required: sheetOf(REQUIRED_CSS),
    defaults: sheetOf(CSS),
    unstyled: () => {
      const owner = options.host.getRootNode();
      return owner instanceof ShadowRoot && owner.host.hasAttribute("unstyled");
    },
  });
  options.host.setAttribute("exportparts", PARTS.replaceAll(" ", ", "));

  let t = options.text ?? createTranslator(resolveLanguage(options.host));
  const described = `pg-keys-${Math.random().toString(36).slice(2)}`;
  const description = document.createElement("span");
  description.id = described;
  description.hidden = true;
  const field = document.createElement("textarea");
  field.setAttribute("part", PARTS);
  field.rows = 1;
  field.spellcheck = false;
  field.autocomplete = "off";
  field.setAttribute("autocapitalize", "off");
  field.setAttribute("autocorrect", "off");
  field.setAttribute("aria-describedby", described);
  field.readOnly = options.readOnly ?? false;
  field.value = options.doc;
  root.append(description, field);

  /** The text the listeners last heard, to tell what an `input` changed. */
  let last = field.value;
  /** Escape was pressed: the next Tab leaves the field. */
  let leaving = false;

  const words = () => {
    description.textContent = keysOf(!!options.onRun, t);
    field.setAttribute(
      "aria-label",
      options.label ??
        (options.name ? t("editorLabelNamed", { name: options.name }) : t("editorLabel")),
    );
  };
  words();

  // The field grows with its lines: its height is what its content needs, set through the
  // CSSOM (no `style` attribute) whenever the text or the width changes.
  let width = -1;
  const grow = () => {
    field.style.blockSize = "auto";
    // Not laid out (hidden): nothing to fit yet; the observer fits it when it appears.
    if (field.scrollHeight === 0) return;
    const border = field.offsetHeight - field.clientHeight;
    field.style.blockSize = `${field.scrollHeight + border}px`;
  };
  grow();
  const resized =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(() => {
          if (field.offsetWidth === width) return;
          width = field.offsetWidth;
          grow();
        })
      : undefined;
  resized?.observe(field);

  /** What a change of the text tells the listeners. */
  const changed = (before: string, typed: boolean, local: boolean) => {
    const text = field.value;
    last = text;
    grow();
    if (local) options.onLocalChange?.(diffText(before, text), text, typed);
    options.onChange?.(text, !local);
  };

  field.addEventListener("input", (event) => {
    const before = last;
    if (field.value === before) return;
    // Undo and redo are not the reader's typing; a paste, a drop, a deletion and a correction are.
    changed(before, !(event as InputEvent).inputType?.startsWith("history"), true);
  });
  field.addEventListener("focus", () => options.onFocus?.());
  field.addEventListener("blur", () => {
    leaving = false;
  });
  field.addEventListener("keydown", (event) => {
    const { key } = event;
    if (key === "Enter" && (event.ctrlKey || event.metaKey) && options.onRun) {
      event.preventDefault();
      options.onRun(event);
      return;
    }
    if (key === "Escape") {
      leaving = true;
      return;
    }
    if (key !== "Tab") {
      if (key !== "Shift") leaving = false;
      return;
    }
    if (leaving || field.readOnly || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    indent(event.shiftKey);
  });

  /** Tab: the indent unit at the caret, or in front of each selected line; Shift+Tab takes one away. */
  function indent(back: boolean): void {
    const unit = options.indent ?? "  ";
    const text = field.value;
    const { selectionStart: from, selectionEnd: to } = field;
    const multi = text.slice(from, to).includes("\n");
    if (!back && !multi) {
      typeInto(field, from, to, unit);
      return;
    }
    const start = text.lastIndexOf("\n", from - 1) + 1;
    const end = to > from && text[to - 1] === "\n" ? to - 1 : to;
    const lines = text.slice(start, end).split("\n");
    const out = lines.map((line) => {
      if (!back) return line === "" ? line : unit + line;
      let cut = 0;
      while (cut < unit.length && (line[cut] === " " || line[cut] === "\t")) cut++;
      return line.slice(cut);
    });
    const block = out.join("\n");
    typeInto(field, start, end, block);
    // The selection keeps its lines: the first moves by its own change, the end by all of them.
    const delta = (i: number) => (out[i] as string).length - (lines[i] as string).length;
    const first = Math.max(start, from + delta(0));
    field.setSelectionRange(first, Math.max(first, to + block.length - (end - start)));
  }

  const setTranslator = (next: Translator): void => {
    t = next;
    words();
  };
  const stopFollowing = options.text
    ? () => {}
    : (() => {
        const follow = () => setTranslator(createTranslator(resolveLanguage(options.host)));
        const stopLanguage = watchLanguage(options.host, follow);
        const stopLocales = onLocales(follow);
        return () => {
          stopLanguage();
          stopLocales();
        };
      })();

  /** Replaces the text with `changes` (against the current text), keeping the selection where it was. */
  const apply = (changes: readonly TextChange[]): void => {
    checkChanges(changes, field.value.length);
    /** Where a position of the old text is in the new one. */
    const map = (at: number): number => {
      let shift = 0;
      for (const c of changes) {
        if (at >= c.to) shift += c.insert.length - (c.to - c.from);
        else return at > c.from ? c.from + shift : at + shift;
      }
      return at + shift;
    };
    const from = map(field.selectionStart);
    const to = map(field.selectionEnd);
    for (const c of [...changes].reverse()) field.setRangeText(c.insert, c.from, c.to, "preserve");
    field.setSelectionRange(from, to);
  };

  return {
    field,
    prefixLines: 0,
    setServer: () => {},
    setReadOnly: (readOnly) => {
      field.readOnly = readOnly;
    },
    setKeymap: () => Promise.resolve(),
    applyRemote: (changes) => {
      if (changes.length === 0) return;
      const before = field.value;
      apply(changes);
      if (field.value !== before) changed(before, false, false);
    },
    applyLocal: (changes) => {
      if (changes.length === 0) return;
      const before = field.value;
      apply(changes);
      if (field.value !== before) changed(before, true, true);
    },
    selection: () => ({ from: field.selectionStart, to: field.selectionEnd }),
    setText: (text) => {
      const before = field.value;
      if (text === before) return;
      field.value = text;
      changed(before, false, true);
    },
    setPrefix: () => {},
    link: () => {},
    mark: () => {},
    text: () => field.value,
    diagnostics: () => [],
    onDiagnostics: () => () => {},
    insert: (text, at) => {
      if (field.readOnly) return false;
      const before = field.value;
      const end = at === "end";
      const from = end ? before.length : field.selectionStart;
      const to = end ? before.length : field.selectionEnd;
      field.setRangeText(text, from, to, "end");
      changed(before, true, true);
      return true;
    },
    focus: (at) => {
      if (at) {
        const place = at === "end" ? field.value.length : 0;
        field.setSelectionRange(place, place);
      }
      field.focus();
    },
    setTranslator,
    destroy: () => {
      stopFollowing();
      resized?.disconnect();
      field.remove();
      description.remove();
    },
  };
}
