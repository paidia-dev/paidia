/// <reference types="vite/client" />
/**
 * The `plain` rung of the editor ladder (docs/plan.md D120): a labelled `<textarea>` in the
 * code's box, behind the same `EditorAdapter` as CodeMirror (D114). A chunk of its own: no
 * CodeMirror, no highlighter and no language server come with it.
 *
 * - **The browser's own field**: touch, spelling (off), screen readers, input methods and the
 *   undo stack are the browser's. Nothing is coloured while typing.
 * - **Keys.** A control's key presses it, Run's Ctrl/⌘+Enter among them (`onKey`, D138; the
 *   key press is the reader's action, D115). Tab indents (a selection of lines indents each), and
 *   Enter keeps the line's indent (D227); Escape, then Tab, leaves the field, as CodeMirror's tab
 *   focus mode does, and the field's description says so.
 * - **Read-only** is `readonly` on the field, changed in place (the selection stays).
 * - **Nothing shifts the code (D106)**: the field takes the static `<pre>`'s font, line height
 *   and padding from the same tokens, and grows with the reader's lines.
 * - **A character that turns the letters after it** (D242) cannot be marked in a field: a line below
 *   it names those the code holds, and is part of the field's description.
 * - What a textarea cannot show is left out: the hidden parts of a cell (`prefix`), so there is no
 *   `setPrefix`. Diagnostics, marks and links are editor parts, which a field has none of (D138).
 * - **Edits** the reader types, pastes or drops are typed input; undo and redo are not (the
 *   same split as CodeMirror's `input.type` events). A site's calls (`applyLocal`, `insert`,
 *   `setText`) set the value directly: the browser may drop its undo steps then. For another
 *   program (`clearHistory`) the field is a new one, since no script empties a field's undo stack.
 * - **Lines** (`lines`, D152): a layer over the field, one element per line of the code, that a
 *   feature's `lines` part marks and numbers; made when a part first asks. A hidden line is not
 *   in the field: the field holds the lines shown, `text()` and every offset the adapter gives
 *   or takes are the whole code's. No change is split or undone for a hidden line: the reader's
 *   edit is of the lines shown, so the hidden lines between them keep their text, and a site's is
 *   made as it is; lines an edit reaches, their line breaks too, are shown from then on (the field
 *   is written again: the browser may drop its undo steps).
 */
import { applyTextChanges, checkChanges, diffText, type TextChange } from "../changes.ts";
import { TURN, turnName } from "../../data/turns.ts";
import type { EditorAdapter, EditorOptions } from "../editor.ts";
import type { CodeLines } from "../model/feature.ts";
import {
  createTranslator,
  onLocales,
  resolveLanguage,
  type Translator,
  watchLanguage,
} from "../i18n.ts";
import { adoptStyles, isUnstyled, keepSlot, sheetOf } from "../styles.ts";
import { tell } from "../tell.ts";
import type { HiddenLines } from "./lines.ts";
import CSS from "./plain.css?raw";

/** What the plain field needs of the options: CodeMirror's `highlighter` and `language` it does not. */
export type PlainOptions = Omit<EditorOptions, "highlighter" | "language">;

/** The module of the lines (`editor/lines.ts`, the chunk `editor-lines`), loaded only for a `lines` part. */
export type LinesModule = typeof import("./lines.ts");

export interface PlainEditor extends EditorAdapter {
  /** The field now: another one once `clearHistory` was called. */
  readonly field: HTMLTextAreaElement;
  /**
   * The field's lines, for the features' `lines` parts (D152): only this field gives them. The
   * model calls it once it loaded the module of the lines; the same lines at each call.
   */
  linesWith(module: LinesModule): CodeLines;
}

/**
 * The lines' text is transparent by its fill, not its `color`: what a feature draws on a line takes
 * that colour, or a mix of it.
 */
const REQUIRED_CSS = `
:host { display: block; position: relative; }
:host([hidden]) { display: none; }
.pg-lines { position: absolute; inset-block-start: 0; inset-inline: 0; box-sizing: border-box;
  block-size: var(--_field);
  margin: 0; overflow: hidden; pointer-events: none; border: 0 solid transparent;
  -webkit-text-fill-color: transparent;
  white-space: pre-wrap; overflow-wrap: normal; direction: ltr; unicode-bidi: isolate; }
`;

/** What the layer of lines takes from the field's computed style, to lie over its lines. */
const GEOMETRY = [
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "line-height",
  "letter-spacing",
  "word-spacing",
  "tab-size",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
];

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
      return owner instanceof ShadowRoot && isUnstyled(owner.host);
    },
  });
  options.host.setAttribute("exportparts", PARTS.replaceAll(" ", ", "));

  let t = options.text ?? createTranslator(resolveLanguage(options.host));
  const described = `pg-keys-${Math.random().toString(36).slice(2)}`;
  const description = document.createElement("span");
  description.id = described;
  description.hidden = true;
  let field = document.createElement("textarea");
  field.setAttribute("part", PARTS);
  field.rows = 1;
  field.spellcheck = false;
  field.autocomplete = "off";
  field.setAttribute("autocapitalize", "off");
  field.setAttribute("autocorrect", "off");
  field.readOnly = options.readOnly ?? false;
  field.value = options.doc;
  // The text to print: a field cannot be parted over pages (D170). The sheet shows it on paper alone.
  const paper = document.createElement("pre");
  paper.className = "pg-paper";
  paper.hidden = true;
  // The characters that turn the letters after them: a field draws no mark at one, so a line names them.
  const turned = document.createElement("p");
  turned.className = "pg-turned";
  turned.id = `${described}-turned`;
  turned.hidden = true;
  field.setAttribute("aria-describedby", `${described} ${turned.id}`);
  root.append(description, field, paper, turned);
  keepSlot(root);

  /** The whole code: the lines the field shows and the hidden ones (D152). */
  let full = options.doc;
  /** The hidden lines: none until a part asks for the lines (`linesWith`). */
  let hidden: HiddenLines | undefined;
  const hiding = (): boolean => (hidden?.size ?? 0) > 0;
  /** Where each line the field shows starts, in the code and in the field; none while all are shown. */
  let shownAt: { code: number[]; field: number[] } | undefined;
  /** The layer of lines over the field, made when a part first asks (`lines`). */
  let layer: HTMLDivElement | undefined;
  const lineListeners = new Set<() => void>();

  /** The text the field shows: the code without its hidden lines. */
  const shownText = (): string => {
    const off = hidden?.lines(full);
    if (!off || off.size === 0) {
      shownAt = undefined;
      return full;
    }
    const code: number[] = [];
    const at: number[] = [];
    const out: string[] = [];
    let length = 0;
    let start = 0;
    full.split("\n").forEach((line, i) => {
      const lineStart = start;
      start += line.length + 1;
      if (off.has(i)) return;
      code.push(lineStart);
      at.push(length);
      out.push(line);
      length += line.length + 1;
    });
    shownAt = { code, field: at };
    return out.join("\n");
  };
  /** An offset of the field in the code. */
  const toCode = (at: number): number => {
    if (!shownAt) return at;
    const { code, field: starts } = shownAt;
    let i = starts.length - 1;
    while (i > 0 && (starts[i] as number) > at) i--;
    return i < 0 ? full.length : (code[i] as number) + at - (starts[i] as number);
  };
  /**
   * A change of the field as changes of the code. The field holds the lines shown alone: what it
   * replaced is their text, a range of the code for each run of them, and the hidden lines between
   * two runs keep theirs. What it inserted goes where the first range starts.
   */
  const toCodeChanges = (c: TextChange): TextChange[] => {
    if (!shownAt || c.to === c.from)
      return [{ from: toCode(c.from), to: toCode(c.to), insert: c.insert }];
    const { code, field: starts } = shownAt;
    const out: TextChange[] = [];
    starts.forEach((start, i) => {
      const from = Math.max(c.from, start);
      const to = Math.min(c.to, starts[i + 1] ?? c.to);
      if (from >= to) return;
      const at = (code[i] as number) + from - start;
      const last = out.at(-1);
      if (last?.to === at) last.to += to - from;
      else out.push({ from: at, to: at + to - from, insert: out.length === 0 ? c.insert : "" });
    });
    return out;
  };
  /** An offset of the code in the field: a place in hidden lines is the start of the next line shown. */
  const toField = (at: number): number => {
    if (!shownAt) return at;
    const { code, field: starts } = shownAt;
    for (let i = 0; i < code.length; i++) {
      const start = code[i] as number;
      const end = start + ((starts[i + 1] ?? field.value.length + 1) - (starts[i] as number) - 1);
      if (at < start) return starts[i] as number;
      if (at <= end) return (starts[i] as number) + at - start;
    }
    return field.value.length;
  };

  /** The text the listeners last heard, to tell what an `input` changed. */
  let last = field.value;
  /** The browser's undo stack holds steps in this field. */
  let steps = false;
  /** Escape was pressed: the next Tab leaves the field. */
  let leaving = false;

  /** Says which characters of the code, its hidden lines too, turn the letters after them (D242). */
  const sayTurned = () => {
    const names = [...new Set(full.match(TURN))].map(turnName);
    // The field is left to right; the words are the language's.
    turned.dir = t.dir;
    turned.hidden = names.length === 0;
    turned.textContent = names.length === 0 ? "" : t("turnedCode", { names: t.list(names) });
  };
  /** What the parts say about lines (`CodeLines.describe`), in the order they said it. */
  const notes = new Set<{ line: number; text: string }>();
  const words = () => {
    const said = [...notes]
      .map(({ line, text }) => ({ line: lines?.number(line), text }))
      .filter((n): n is { line: number; text: string } => n.line !== undefined)
      .sort((a, b) => a.line - b.line)
      .map(({ line, text }) => t("lineNote", { line, text }));
    description.textContent = [keysOf(!!options.onKey, t), ...said].join(" ");
    field.setAttribute(
      "aria-label",
      options.label ??
        (options.name ? t("editorLabelNamed", { name: options.name }) : t("editorLabel")),
    );
    sayTurned();
  };
  words();

  // The field grows with its lines: its height is what its content needs, set through the
  // CSSOM (no `style` attribute) whenever the text or the width changes.
  let width = -1;
  const grow = () => {
    paper.textContent = field.value;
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
          align();
        })
      : undefined;
  resized?.observe(field);

  /** The layer lies over the field: its geometry, its height and its scroll. */
  const align = () => {
    if (!layer) return;
    const computed = getComputedStyle(field);
    for (const name of GEOMETRY) layer.style.setProperty(name, computed.getPropertyValue(name));
    layer.style.setProperty("--_field", `${field.offsetHeight}px`);
    layer.scrollLeft = field.scrollLeft;
  };
  /** The lines again, new elements each: after a change of the code or of the hidden lines. */
  const drawLines = () => {
    if (!layer) return;
    const off = hidden?.lines(full) ?? new Set<number>();
    layer.replaceChildren(
      ...full.split("\n").map((line, i) => {
        const element = document.createElement("div");
        // An empty line is a line's height too.
        element.textContent = line || "\u200b";
        element.hidden = off.has(i);
        return element;
      }),
    );
    align();
    tell(lineListeners);
  };
  /** The field shows the code as it is now, the selection kept (`code`: it in the code). */
  const show = (code = { from: toCode(field.selectionStart), to: toCode(field.selectionEnd) }) => {
    field.value = shownText();
    field.setSelectionRange(toField(code.from), toField(code.to));
    last = field.value;
    grow();
    drawLines();
  };

  /** What a change of the code (from `before`) tells the listeners. */
  const changed = (
    before: string,
    typed: boolean,
    local: boolean,
    changes?: readonly TextChange[],
    history = false,
  ) => {
    last = field.value;
    grow();
    drawLines();
    sayTurned();
    if (local)
      options.onLocalChange?.({
        changes: changes ?? diffText(before, full),
        text: full,
        typed,
        history,
      });
    options.onChange?.({ text: full, remote: !local });
  };

  /**
   * What an `input` changed of `before`. A diff alone cannot tell which of two equal letters is the new
   * one, and what follows the code (a hidden span, a note's line) would move by its guess: the caret is
   * after what was put in, or where text was taken out.
   */
  const madeOf = (before: string): TextChange[] => {
    const now = field.value;
    const guess = diffText(before, now);
    const [c] = guess;
    const caret = field.selectionEnd;
    const from = c ? caret - c.insert.length : -1;
    if (!c || from < 0) return guess;
    const made = { from, to: from + c.to - c.from, insert: now.slice(from, caret) };
    const fits = before.slice(0, from) + made.insert + before.slice(made.to) === now;
    return fits ? [made] : guess;
  };

  /**
   * Hears the field, the first one and each that `clearHistory` makes. Not its root: what a part puts beside the
   * field, such as a note with a link, has keys and a focus of its own.
   */
  const hear = (its: HTMLTextAreaElement) => {
    its.addEventListener("input", onInput);
    its.addEventListener("keydown", onKeyDown);
    its.addEventListener("focus", () => options.onFocus?.());
    its.addEventListener("blur", () => {
      leaving = false;
    });
    its.addEventListener("scroll", () => {
      if (layer) layer.scrollLeft = its.scrollLeft;
    });
  };
  hear(field);

  function onInput(event: Event): void {
    steps = true;
    const before = last;
    if (field.value === before) return;
    // Undo and redo are not the reader's typing; a paste, a drop, a deletion and a correction are.
    const history = (event as InputEvent).inputType?.startsWith("history") === true;
    const typed = !history;
    const was = full;
    if (!shownAt) {
      full = field.value;
      changed(was, typed, true, madeOf(before), history);
      return;
    }
    const changes = madeOf(before).flatMap(toCodeChanges);
    full = applyTextChanges(full, changes);
    if (hidden?.map(changes)) {
      // The edit reached hidden lines (it took a line break beside them): they are in the field
      // from now on, the caret after what was typed (D152).
      const first = changes[0] as TextChange;
      const at = first.from + first.insert.length;
      field.value = shownText();
      field.setSelectionRange(toField(at), toField(at));
    } else shownText();
    changed(was, typed, true, changes, history);
  }

  function onKeyDown(event: KeyboardEvent): void {
    const { key } = event;
    // A control's key, before the field's own keys.
    if (options.onKey?.(event)) {
      event.preventDefault();
      return;
    }
    if (key === "Escape") {
      leaving = true;
      return;
    }
    const command = event.ctrlKey || event.altKey || event.metaKey;
    if (key !== "Tab") {
      if (key !== "Shift") leaving = false;
      if (key === "Enter" && !command && !event.isComposing && !field.readOnly) newLine(event);
      return;
    }
    if (leaving || field.readOnly || command) return;
    event.preventDefault();
    indent(event.shiftKey);
  }

  /** Enter: the new line starts where the one before it does (D227). Without an indent the key is the browser's. */
  function newLine(event: KeyboardEvent): void {
    const { selectionStart: from, selectionEnd: to, value } = field;
    const blank = /^[ \t]*/.exec(value.slice(value.lastIndexOf("\n", from - 1) + 1, from))?.[0];
    if (!blank) return;
    event.preventDefault();
    typeInto(field, from, to, `\n${blank}`);
  }

  /** Tab: the indent unit at the caret, or in front of each selected line; Shift+Tab takes one away. */
  function indent(back: boolean): void {
    const unit = options.syntax?.indentUnit ?? "  ";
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

  const stopFollowing = options.text
    ? () => {}
    : (() => {
        const follow = () => {
          t = createTranslator(resolveLanguage(options.host));
          words();
        };
        const stopLanguage = watchLanguage(options.host, follow);
        const stopLocales = onLocales(follow);
        return () => {
          stopLanguage();
          stopLocales();
        };
      })();

  /** Replaces the text with `changes` (against the current text), keeping the selection where it was. */
  const apply = (changes: readonly TextChange[]): void => {
    checkChanges(changes, full.length);
    /** Where a position of the old text is in the new one. */
    const map = (at: number): number => {
      let shift = 0;
      for (const c of changes) {
        if (at >= c.to) shift += c.insert.length - (c.to - c.from);
        else return at > c.from ? c.from + shift : at + shift;
      }
      return at + shift;
    };
    if (hidden && hiding()) {
      // A change that reaches hidden lines shows them; the field shows the lines shown after it.
      const code = { from: map(toCode(field.selectionStart)), to: map(toCode(field.selectionEnd)) };
      full = applyTextChanges(full, changes);
      hidden.map(changes);
      show(code);
      return;
    }
    const from = map(field.selectionStart);
    const to = map(field.selectionEnd);
    for (const c of [...changes].reverse()) field.setRangeText(c.insert, c.from, c.to, "preserve");
    field.setSelectionRange(from, to);
    full = field.value;
  };

  /** The layer of lines, made at a part's first call. */
  const ensureLayer = (): HTMLDivElement => {
    if (!layer) {
      layer = document.createElement("div");
      layer.className = "pg-lines";
      layer.setAttribute("aria-hidden", "true");
      // Below the lines stays the line that names the characters: on paper the layer is in the flow.
      root.append(layer, turned);
      drawLines();
    }
    return layer;
  };
  let lines: CodeLines | undefined;
  const linesWith = (module: LinesModule): CodeLines => {
    if (lines) return lines;
    const held = new module.HiddenLines();
    hidden = held;
    lines = {
      elements: () => [...ensureLayer().children] as HTMLElement[],
      hide: (from, to) => {
        ensureLayer();
        const showAgain = held.add(full, from, to);
        show();
        return () => {
          if (showAgain()) show();
        };
      },
      number: (line) => module.shownNumber(held.lines(full), module.lineStarts(full).length, line),
      onChange: (listener) => {
        lineListeners.add(listener);
        return () => lineListeners.delete(listener);
      },
      describe: (line, text) => {
        const note = { line, text };
        notes.add(note);
        words();
        return () => {
          if (notes.delete(note)) words();
        };
      },
    };
    return lines;
  };

  return {
    get field() {
      return field;
    },
    linesWith,
    setReadOnly: (readOnly) => {
      field.readOnly = readOnly;
    },
    applyRemote: (changes) => {
      if (changes.length === 0) return;
      const before = full;
      apply(changes);
      if (full !== before) changed(before, false, false);
    },
    applyLocal: (changes) => {
      if (changes.length === 0) return;
      const before = full;
      apply(changes);
      if (full !== before) changed(before, false, true, changes);
    },
    selection: () => ({ from: toCode(field.selectionStart), to: toCode(field.selectionEnd) }),
    setText: (text) => {
      const before = full;
      if (text === before) return;
      if (hiding()) apply(diffText(before, text));
      else {
        field.value = text;
        full = text;
      }
      changed(before, false, true);
    },
    clearHistory: () => {
      if (!steps) return;
      steps = false;
      const { value, selectionStart, selectionEnd } = field;
      const focused = root.activeElement === field;
      const next = field.cloneNode() as HTMLTextAreaElement;
      next.value = value;
      hear(next);
      resized?.unobserve(field);
      field.replaceWith(next);
      field = next;
      resized?.observe(field);
      field.setSelectionRange(selectionStart, selectionEnd);
      if (focused) field.focus({ preventScroll: true });
    },
    text: () => full,
    insert: (text, at) => {
      if (field.readOnly) return false;
      const before = full;
      // What the reader selected is text of the lines shown, as what they type over is.
      const changes =
        at === "end"
          ? [{ from: before.length, to: before.length, insert: text }]
          : toCodeChanges({ from: field.selectionStart, to: field.selectionEnd, insert: text });
      const { from, to } = changes[0] as TextChange;
      if (hiding()) {
        apply(changes);
        const caret = toField(from + text.length);
        field.setSelectionRange(caret, caret);
      } else {
        field.setRangeText(text, from, to, "end");
        full = field.value;
      }
      changed(before, false, true);
      return true;
    },
    focus: (at) => {
      if (at) {
        const place = at === "end" ? field.value.length : 0;
        field.setSelectionRange(place, place);
      }
      // As CodeMirror takes it: the page stays where it is, unless a place was asked for.
      field.focus({ preventScroll: !at });
    },
    destroy: () => {
      stopFollowing();
      resized?.disconnect();
      lineListeners.clear();
      layer?.remove();
      field.remove();
      paper.remove();
      turned.remove();
      description.remove();
    },
  };
}
