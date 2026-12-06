/**
 * The page's marks in the editor (docs/plan.md D90): the lines and words `markers` names, the
 * bands that parts of an output map to, and the deleted lines of a `diff` fence. A chunk of its
 * own, loaded when a playground declares marks, bands or deleted lines; a page that declares
 * none never downloads it, and `plain` draws none.
 *
 * - **Lines** are kept as offsets and mapped through each change; a range whose text is gone
 *   leaves. **Words** are matched again on each change. The classes are the static view's
 *   (`pg-line-mark`, `pg-line-ins`, `pg-line-del`, `pg-word-*`), so a block reads the same
 *   before and after the editor mounts.
 * - **The gutter** holds the number of each band that starts on a line and the
 *   sign of an inserted or deleted line: text, never colour alone. It has no width of its own:
 *   its cells sit in the code's padding, so a mark or a band that appears later moves nothing
 *   (D106). A range's label follows its first line's text, as in the static view.
 * - **A screen reader** hears a hidden word before the first line of a range: what it is (the
 *   page's language) and its label.
 * - **Deleted lines** are block widgets above the line they stood before, struck through and not
 *   in the document.
 */
import type {
  Compartment,
  Extension,
  Range,
  StateEffect,
  StateField,
  Text,
} from "@codemirror/state";
import type {
  Decoration as Deco,
  DecorationSet,
  EditorView,
  GutterMarker,
  gutter,
  WidgetType,
} from "@codemirror/view";
import { type Marker, type MarkType, resolveMarkers } from "../../protocol/fence.ts";
import { addDefaultSheet } from "../styles.ts";
import { plainOf } from "../tokens.ts";
import { MARK_TOKENS } from "../tokens-marks.ts";
import type { EditorDecorations } from "../editor.ts";

/**
 * CodeMirror's own classes and functions, handed in by the editor: this chunk imports none of
 * them, so the build keeps CodeMirror in the editor's chunk and does not split a shared one off
 * (a page that never marks fetches the same files as before).
 */
export interface Cm {
  StateEffect: typeof StateEffect;
  StateField: typeof StateField;
  Decoration: typeof Deco;
  EditorView: typeof EditorView;
  GutterMarker: typeof GutterMarker;
  gutter: typeof gutter;
  WidgetType: typeof WidgetType;
}

/** What the extension needs of its editor. */
export interface MarksSetup {
  /** The offset where the reader's code starts: before it, the document is the prefix. */
  start(): number;
  /** The words a screen reader hears. */
  words(): { inserted: string; deleted: string; marked: string };
}

/** The editor the marks are drawn in: its view, the compartment they take, the page's words. */
export interface MarksHost {
  view: EditorView;
  slot: Compartment;
  start(): number;
  t(key: "markInserted" | "markDeleted" | "markMarked"): string;
  /** A design token as a CSS value. */
  v(token: string): string;
}

interface Span {
  from: number;
  to: number;
}
interface LineSpan extends Span {
  type: MarkType;
  label?: string;
}
interface BandSpan extends Span {
  n: number;
}
interface Gap {
  at: number;
  /** The deleted lines come after the last line of the document. */
  end: boolean;
  lines: readonly string[];
}
interface Parts {
  lines: LineSpan[];
  /** The word markers, matched again after each change. */
  words: readonly Marker[];
  bands: BandSpan[];
  gaps: Gap[];
}
interface Marks extends Parts {
  deco: DecorationSet;
}

const SIGN = { mark: "", ins: "+", del: "-" } as const;

/**
 * The marks' look in the editor (D90), on the page's tokens: a sheet the editor adds to every
 * root the first time it draws a mark, in the default look's cascade layer.
 */
export const marksCss = (base: (token: string) => string): string => {
  const v = (token: string): string => {
    const own = MARK_TOKENS.find((t) => t.name === token);
    return own
      ? `var(--pg-${token}, var(--pgd-${token}, var(--pgt-${token}, ${plainOf(own)})))`
      : base(token);
  };
  return `
@layer paidia {
/* The page's marks, bands and deleted lines (D90): the static view's classes, on the same tokens. */
.cm-editor .pg-line-mark { background: ${v("mark")}; }
.cm-editor .pg-line-ins { background: ${v("ins")}; }
.cm-editor .pg-line-del { background: ${v("del")}; }
.cm-editor .pg-word-mark { background: ${v("mark")}; border-radius: ${v("radius-small")}; }
.cm-editor .pg-word-ins { background: ${v("ins")}; border-radius: ${v("radius-small")}; }
.cm-editor .pg-word-del { background: ${v("del")}; border-radius: ${v("radius-small")}; }
${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `.cm-editor .pg-band-${n} { background: ${v(`band-${n}`)}; }`).join("\n")}
.cm-editor .pg-band { border-radius: ${v("radius-small")}; }
.cm-editor .pg-marks-gutter { color: ${v("gutter")}; width: 0; min-width: 0; overflow: visible; }
.cm-editor .pg-marks-gutter .cm-gutterElement { position: relative; padding: 0; }
.cm-editor .pg-marks-cell { position: absolute; inset-inline-start: 0; display: inline-flex;
  pointer-events: none; font-size: 0.7em; line-height: inherit; }
.cm-editor .pg-marks-label { opacity: 0.7; font-size: 0.85em; user-select: none; }
.cm-editor .pg-marks-band { min-width: 1.2em; text-align: center; border-radius: ${v("radius-small")};
  color: ${v("fg")}; }
.cm-editor .pg-removed { cursor: default; }
.cm-editor .pg-removed-line { padding-inline: ${v("editor-padding-inline")}; }
.cm-editor .pg-removed del { text-decoration: line-through; }
.cm-editor .pg-removed .pg-sign { user-select: none; padding-inline-end: 1ch; }
@media (forced-colors: active) {
  .cm-editor :is(.pg-line-mark, .pg-word-mark, .pg-band) { background: transparent;
    outline: 1px solid Highlight; outline-offset: -1px; }
  .cm-editor :is(.pg-line-ins, .pg-word-ins) { background: transparent;
    outline: 1px solid LinkText; outline-offset: -1px; }
  .cm-editor :is(.pg-line-del, .pg-word-del) { background: transparent;
    outline: 1px dashed ActiveText; outline-offset: -1px; }
  .cm-editor .pg-marks-band { outline: 1px solid CanvasText; background: transparent; } }
}
`;
};

/** The marks extension over the editor's CodeMirror. */
export function createMarks(cm: Cm, host: MarksHost) {
  const { StateEffect, StateField, Decoration, EditorView, GutterMarker, gutter, WidgetType } = cm;
  /** Replaces what is drawn; `null` takes it all away. */
  const setMarks = StateEffect.define<EditorDecorations | null>();

  /** A hidden word before a range, for a screen reader. */
  class Cue extends WidgetType {
    readonly text: string;
    constructor(text: string) {
      super();
      this.text = text;
    }
    override eq(other: Cue): boolean {
      return other.text === this.text;
    }
    toDOM(): HTMLElement {
      const cue = document.createElement("span");
      cue.className = "pg-sr";
      cue.textContent = this.text;
      return cue;
    }
  }

  /** A range's label, after the text of its first line, as the static view draws it. */
  class Label extends WidgetType {
    readonly text: string;
    constructor(text: string) {
      super();
      this.text = text;
    }
    override eq(other: Label): boolean {
      return other.text === this.text;
    }
    toDOM(): HTMLElement {
      const label = document.createElement("span");
      label.className = "pg-marks-label";
      label.setAttribute("aria-hidden", "true");
      label.textContent = ` ${this.text}`;
      return label;
    }
    override ignoreEvent(): boolean {
      return true;
    }
  }

  /** The deleted lines that stood before a line of the code: not in the document, not editable. */
  class Gone extends WidgetType {
    readonly lines: readonly string[];
    readonly word: string;
    constructor(lines: readonly string[], word: string) {
      super();
      this.lines = lines;
      this.word = word;
    }
    override eq(other: Gone): boolean {
      return other.word === this.word && other.lines.join("\n") === this.lines.join("\n");
    }
    toDOM(): HTMLElement {
      const block = document.createElement("div");
      block.className = "pg-removed";
      block.setAttribute("contenteditable", "false");
      for (const text of this.lines) {
        const line = document.createElement("div");
        line.className = "pg-line-del pg-removed-line";
        const sign = document.createElement("span");
        sign.className = "pg-sign";
        sign.setAttribute("aria-hidden", "true");
        sign.textContent = "-";
        const cue = document.createElement("span");
        cue.className = "pg-sr";
        cue.textContent = `${this.word}: `;
        const del = document.createElement("del");
        del.textContent = text;
        line.append(sign, cue, del);
        block.append(line);
      }
      return block;
    }
    override ignoreEvent(): boolean {
      return true;
    }
  }

  /** What the gutter says of one line: a label, band numbers, a sign. */
  class Cell extends GutterMarker {
    readonly label: string;
    readonly bands: readonly number[];
    readonly sign: string;
    constructor(label: string, bands: readonly number[], sign: string) {
      super();
      this.label = label;
      this.bands = bands;
      this.sign = sign;
    }
    override eq(other: Cell): boolean {
      return (
        other.label === this.label &&
        other.sign === this.sign &&
        other.bands.join() === this.bands.join()
      );
    }
    override toDOM(): HTMLElement {
      const cell = document.createElement("span");
      cell.className = "pg-marks-cell";
      const parts: [string, string][] = [
        ...(this.label ? [[this.label, "pg-marks-label"] as [string, string]] : []),
        ...this.bands.map((n): [string, string] => [String(n), `pg-marks-band pg-band-${n}`]),
        ...(this.sign ? [[this.sign, "pg-marks-sign"] as [string, string]] : []),
      ];
      for (const [text, className] of parts) {
        const part = document.createElement("span");
        part.className = className;
        part.textContent = text;
        cell.append(part);
      }
      return cell;
    }
  }

  const mapSpan = (span: Span, changes: { mapPos(pos: number, assoc: number): number }) => {
    const from = changes.mapPos(span.from, 1);
    const to = changes.mapPos(span.to, -1);
    // The text it marked is gone.
    return span.to > span.from ? to > from : to >= from;
  };

  function marksExtension(setup: MarksSetup): Extension {
    /** The code's line `n` (from 1) as a line of the document, clamped. */
    const lineOf = (doc: Text, n: number) => doc.line(Math.max(1, Math.min(doc.lines, n)));
    const baseOf = (doc: Text) => doc.lineAt(Math.min(setup.start(), doc.length)).number - 1;

    const decorations = (doc: Text, parts: Parts): DecorationSet => {
      const spoken = setup.words();
      const ranges: Range<Deco>[] = [];
      for (const span of parts.lines) {
        const first = doc.lineAt(span.from).number;
        const last = doc.lineAt(span.to).number;
        for (let n = first; n <= last; n++)
          ranges.push(Decoration.line({ class: `pg-line-${span.type}` }).range(doc.line(n).from));
        const word =
          span.type === "ins"
            ? spoken.inserted
            : span.type === "del"
              ? spoken.deleted
              : spoken.marked;
        if (span.label)
          ranges.push(
            Decoration.widget({ widget: new Label(span.label), side: 1 }).range(doc.line(first).to),
          );
        ranges.push(
          Decoration.widget({
            widget: new Cue(`${word}${span.label ? ` ${span.label}` : ""}: `),
            side: -1,
          }).range(doc.line(first).from),
        );
      }
      const base = baseOf(doc);
      const found = resolveMarkers(
        doc.sliceString(Math.min(setup.start(), doc.length)),
        parts.words,
      );
      for (const w of found.words) {
        if (base + w.line > doc.lines) continue;
        const at = doc.line(base + w.line).from + w.start;
        ranges.push(
          Decoration.mark({ class: `pg-word-${w.type}` }).range(at, at + w.end - w.start),
        );
      }
      for (const band of parts.bands)
        if (band.to > band.from)
          ranges.push(
            Decoration.mark({ class: `pg-band pg-band-${band.n}` }).range(band.from, band.to),
          );
      for (const gap of parts.gaps)
        ranges.push(
          Decoration.widget({
            widget: new Gone(gap.lines, spoken.deleted),
            block: true,
            side: gap.end ? 1 : -1,
          }).range(gap.end ? doc.length : Math.min(gap.at, doc.length)),
        );
      return Decoration.set(ranges, true);
    };

    /** What the page asked for, as places in the document as it is now; what it left out stays. */
    const resolve = (doc: Text, spec: EditorDecorations, before: Parts | undefined): Marks => {
      const base = baseOf(doc);
      const parts: Parts = {
        lines: before?.lines ?? [],
        words: before?.words ?? [],
        bands: before?.bands ?? [],
        gaps: before?.gaps ?? [],
      };
      const place = (line: number, character: number) => {
        const at = lineOf(doc, base + line + 1);
        return Math.min(at.from + character, at.to);
      };
      if (spec.markers) {
        const found = resolveMarkers(
          doc.sliceString(Math.min(setup.start(), doc.length)),
          spec.markers,
        );
        parts.lines = found.lines.map(
          (l): LineSpan => ({
            from: lineOf(doc, base + l.from).from,
            to: lineOf(doc, base + l.to).to,
            type: l.type,
            ...(l.label === undefined ? {} : { label: l.label }),
          }),
        );
        parts.words = spec.markers.filter((m) => "text" in m);
      }
      if (spec.bands)
        parts.bands = spec.bands.map(
          (b): BandSpan => ({
            n: b.n,
            from: place(b.range.start.line, b.range.start.character),
            to: place(b.range.end.line, b.range.end.character),
          }),
        );
      if (spec.removed) {
        const total = doc.lines - base;
        parts.gaps = [];
        for (const r of spec.removed) {
          const end = r.before > total;
          const at = end ? doc.length : lineOf(doc, base + r.before).from;
          const last = parts.gaps[parts.gaps.length - 1];
          if (last && last.end === end && last.at === at) last.lines = [...last.lines, r.text];
          else parts.gaps.push({ at, end, lines: [r.text] });
        }
      }
      return { ...parts, deco: decorations(doc, parts) };
    };

    const field = StateField.define<Marks | undefined>({
      create: () => undefined,
      update(value, tr) {
        for (const effect of tr.effects)
          if (effect.is(setMarks))
            return effect.value ? resolve(tr.newDoc, effect.value, value) : undefined;
        if (!value || !tr.docChanged) return value;
        const { changes } = tr;
        const parts: Parts = {
          lines: value.lines.flatMap((l) =>
            mapSpan(l, changes)
              ? [{ ...l, from: changes.mapPos(l.from, 1), to: changes.mapPos(l.to, -1) }]
              : [],
          ),
          words: value.words,
          bands: value.bands.flatMap((b) =>
            mapSpan(b, changes)
              ? [{ ...b, from: changes.mapPos(b.from, 1), to: changes.mapPos(b.to, -1) }]
              : [],
          ),
          gaps: value.gaps.map((g) => ({ ...g, at: changes.mapPos(g.at, -1) })),
        };
        return { ...parts, deco: decorations(tr.newDoc, parts) };
      },
      provide: (f) => EditorView.decorations.from(f, (marks) => marks?.deco ?? Decoration.none),
    });

    return [
      field,
      gutter({
        class: "pg-marks-gutter",
        lineMarker(view, line) {
          const marks = view.state.field(field);
          if (!marks) return null;
          const doc = view.state.doc;
          const n = doc.lineAt(line.from).number;
          let sign = "";
          for (const span of marks.lines) {
            const first = doc.lineAt(span.from).number;
            if (n < first || n > doc.lineAt(span.to).number) continue;
            sign ||= SIGN[span.type];
          }
          const bands = marks.bands.filter((b) => doc.lineAt(b.from).number === n).map((b) => b.n);
          return sign || bands.length > 0 ? new Cell("", bands, sign) : null;
        },
        lineMarkerChange: (update) =>
          update.docChanged ||
          update.transactions.some((tr) => tr.effects.some((e) => e.is(setMarks))),
        // The column has no width: its cells sit in the code's own padding, so nothing moves (D106).
        initialSpacer: () => new Cell("", [8], "+"),
      }),
    ];
  }

  let ready = false;
  return {
    /** Draws what the editor was given, or takes it away (`null`). */
    draw(drawn: EditorDecorations | null): void {
      if (!ready) {
        ready = true;
        addDefaultSheet(marksCss(host.v));
        host.view.dispatch({
          effects: host.slot.reconfigure(
            marksExtension({
              start: host.start,
              words: () => ({
                inserted: host.t("markInserted"),
                deleted: host.t("markDeleted"),
                marked: host.t("markMarked"),
              }),
            }),
          ),
        });
      }
      host.view.dispatch({ effects: setMarks.of(drawn) });
    },
    setMarks,
    marksExtension,
  };
}
