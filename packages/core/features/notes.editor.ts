/// <reference types="vite/client" />
/**
 * The `notes` feature's part of the editor on the `basic` and `full` rungs (docs/plan.md D96): what a
 * build answered for the code's `^?`, `^|` and `^^^` lines, the spans the code hides, and the files
 * beside it. A chunk of its own, loaded with an editor above `plain` for a playground with notes;
 * `notes.lines.ts` draws them on `plain`, on `none` and until this editor is there.
 *
 * - **A hover or a completion note** is a block widget after its line, its text set as text.
 * - **An author's note** (D206) is a widget at the end of its line, its button (`notes.button.ts`); one
 *   on a part fixed beside the code (D197) is at that part's line in the document.
 *   On a line longer than the box the code ends before the button.
 * - **A highlight** is a mark over its range.
 * - **A hidden span** is whole lines the reader does not see: a block replacement the cursor steps
 *   over (an atomic range). Spans that overlap or touch are drawn as one. No change is split or
 *   refused for one: a change that touches a span (enters it, crosses an edge of it, covers it or
 *   deletes a line break around it) is made whole and shows the span from then on, as folded code
 *   unfolds when it is edited; every other change leaves it hidden. The reader's typing, a format
 *   or a rename, a server's edit and a site's are one rule. Why: a change cut at a span's edge puts
 *   its new text beside the old span or drops it, and a run reads code twice or not at all.
 * - **The gutter** counts the lines shown: each line after a hidden span gets its number as a
 *   marker of the line-number gutter (`lineNumberMarkers`), which takes the place of the editor's
 *   own number there.
 * - **A file beside the code** is a folded box above it, never editable.
 *
 * All are mapped through each change. The feature keeps the notes and says when they change; the
 * part keeps them where the changes moved them in between, by the same rule (`reaches`).
 */
import {
  type EditorState,
  type Extension,
  Facet,
  type Range as Placed,
  RangeSet,
  StateEffect,
  StateField,
  type Text,
  type Transaction,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  type GutterMarker,
  lineNumberMarkers,
  ViewPlugin,
  WidgetType,
} from "@codemirror/view";
import type { ShownPart } from "../../data/attributes.ts";
import type { Position } from "../../protocol/index.ts";
import { codeText } from "../code-text.ts";
import { codeReader, LineNumber, offsetOf, positionAt, readersCode } from "../editor/code.ts";
import type { EditorContext } from "../model/feature.ts";
import { reaches } from "../editor/lines.ts";
import { addDefaultSheet } from "../styles.ts";
import type { NoteButtons } from "./notes.button.ts";
import css from "./notes.css?raw";
import type { NoteFile, NotesSide, PlacedNote } from "./notes.ts";

/** A box under a line: a hover's or a completion's text, as text. */
class Box extends WidgetType {
  readonly kind: string;
  readonly text: string;
  constructor(kind: string, text: string) {
    super();
    this.kind = kind;
    this.text = text;
  }
  override eq(other: Box): boolean {
    return other.kind === this.kind && other.text === this.text;
  }
  toDOM(): HTMLElement {
    const box = document.createElement("div");
    box.className = `pg-note pg-note-${this.kind}`;
    box.setAttribute("role", "note");
    box.textContent = this.text;
    return box;
  }
}

/** An author's note at the end of its line. */
class NoteButton extends WidgetType {
  readonly note: Held;
  readonly buttons: NoteButtons;
  constructor(note: Held, buttons: NoteButtons) {
    super();
    this.note = note;
    this.buttons = buttons;
  }
  override eq(other: NoteButton): boolean {
    return other.note.n === this.note.n && other.note.text === this.note.text;
  }
  toDOM(view: EditorView): HTMLElement {
    return this.buttons.button(this.note, view.dom);
  }
  override destroy(dom: HTMLElement): void {
    this.buttons.gone(dom, true);
  }
  // Its press, its keys and the text it opens are the reader's, not the editor's.
  override ignoreEvent(): boolean {
    return true;
  }
}

/** A file beside the code, folded until the reader opens it. */
class File extends WidgetType {
  readonly file: NoteFile;
  constructor(file: NoteFile) {
    super();
    this.file = file;
  }
  override eq(other: File): boolean {
    return other.file.name === this.file.name && other.file.text === this.file.text;
  }
  toDOM(): HTMLElement {
    const details = document.createElement("details");
    details.className = "pg-note-file";
    const summary = document.createElement("summary");
    summary.textContent = this.file.name;
    const text = document.createElement("pre");
    text.append(...codeText(this.file.text));
    details.append(summary, text);
    return details;
  }
  /** The new text of a file, such as one that another playground makes (D262), leaves its box as the reader has it, open or not. */
  override updateDOM(dom: HTMLElement): boolean {
    const [summary, text] = dom.children;
    if (summary?.textContent !== this.file.name) return false;
    text?.replaceChildren(...codeText(this.file.text));
    return true;
  }
  // The reader opens and closes it, and selects its text; the editor does not take those events.
  override ignoreEvent(): boolean {
    return true;
  }
}

/** A note held by the field, in the document's offsets. */
interface Held {
  readonly kind: PlacedNote["kind"];
  readonly from: number;
  readonly to: number;
  readonly text?: string | undefined;
  readonly n?: number | undefined;
}

/** What the field keeps: the notes, the files, and what they draw. */
interface NotesValue {
  readonly notes: readonly Held[];
  readonly files: readonly NoteFile[];
  readonly deco: DecorationSet;
  /** The hidden spans drawn, none overlapping or touching another: the ranges the cursor steps over. */
  readonly hidden: DecorationSet;
  readonly numbers: RangeSet<GutterMarker>;
}

/**
 * Where a part fixed beside the code (D197) starts in the document: the prelude's lines end before
 * the code, the text after it ends the document. None where the document does not hold it.
 */
function partStart(doc: Text, code: number, part: ShownPart, side: NotesSide): number | undefined {
  const text = side.fixed()[part]?.text;
  if (text === undefined) return undefined;
  const at = part === "prelude" ? code - text.length - 1 : doc.length - text.length;
  return at >= 0 && doc.sliceString(at, at + text.length) === text ? at : undefined;
}

/**
 * The notes in the document's offsets, placed by line and character from the start of the code or of
 * their part, each end clamped to its line: a note the code outgrew stays on its own line.
 */
function held(doc: Text, code: number, side: NotesSide): Held[] {
  return side.notes().flatMap((n) => {
    const start = n.part ? partStart(doc, code, n.part, side) : code;
    if (start === undefined) return [];
    const first = positionAt(doc, start);
    const at = (p: Position) =>
      offsetOf(doc, {
        line: first.line + p.line,
        character: (p.line === 0 ? first.character : 0) + p.character,
      });
    return [{ kind: n.kind, from: at(n.start), to: at(n.end), text: n.text, n: n.n }];
  });
}

/** What the notes draw: boxes, marks, the hidden spans, the files and the gutter's numbers. */
function drawn(state: EditorState, notes: readonly Held[], files: readonly NoteFile[]): NotesValue {
  const doc = state.doc;
  const { from: start, numberedFrom } = readersCode(state);
  const ranges: Placed<Decoration>[] = [];
  for (const file of files) {
    // `file`: by which F12 finds the box (`editor/actions.ts`, D179).
    const spec = { widget: new File(file), block: true, side: -1, file: file.name };
    ranges.push(Decoration.widget(spec).range(start));
  }
  // Whole lines only: a span that starts or ends inside a line hides nothing. Spans that overlap
  // or follow each other are one, so that each line is hidden once.
  const spans: { from: number; to: number }[] = [];
  const whole = notes
    .filter(
      (n) =>
        n.kind === "hidden" &&
        n.from >= start &&
        n.to > n.from &&
        n.from === doc.lineAt(n.from).from &&
        n.to === doc.lineAt(n.to).to,
    )
    .sort((a, b) => a.from - b.from);
  for (const n of whole) {
    const last = spans.at(-1);
    if (last && n.from <= last.to + 1) last.to = Math.max(last.to, n.to);
    else spans.push({ from: n.from, to: n.to });
  }
  const replaced = spans.map((s) => Decoration.replace({ block: true }).range(s.from, s.to));
  ranges.push(...replaced);
  const hiddenLines = spans.map(
    (s) => [doc.lineAt(s.from).number, doc.lineAt(s.to).number] as [number, number],
  );
  const buttons = state.facet(sideOf)?.buttons();
  for (const n of notes) {
    if (n.kind === "hidden") continue;
    if (n.kind === "note") {
      // After a mark's label, as in the static view.
      if (buttons && n.to > n.from) {
        const at = doc.lineAt(n.from).to;
        ranges.push(Decoration.widget({ widget: new NoteButton(n, buttons), side: 2 }).range(at));
      }
    } else if (n.kind === "highlight") {
      if (n.to > n.from) ranges.push(Decoration.mark({ class: "pg-note-hl" }).range(n.from, n.to));
    } else if (n.text) {
      const at = doc.lineAt(n.from).to;
      ranges.push(
        Decoration.widget({ widget: new Box(n.kind, n.text), block: true, side: 1 }).range(at),
      );
    }
  }
  return {
    notes,
    files,
    deco: Decoration.set(ranges, true),
    hidden: Decoration.set(replaced, true),
    numbers: numbersAfter(doc, doc.lineAt(numberedFrom).number - 1, hiddenLines),
  };
}

/**
 * The numbers of the lines after a hidden span, counted over the lines shown from the first
 * that has a number (`before`: how many lines have none, as the editor's own numbers leave them out).
 */
function numbersAfter(
  doc: Text,
  before: number,
  hidden: readonly [number, number][],
): RangeSet<GutterMarker> {
  if (hidden.length === 0) return RangeSet.empty;
  const spans = [...hidden].sort((a, b) => a[0] - b[0]);
  const markers: Placed<GutterMarker>[] = [];
  let gone = 0;
  let next = 0;
  for (let n = (spans[0] as [number, number])[0]; n <= doc.lines; n++) {
    const span = spans[next];
    if (span && n >= span[0]) {
      if (n <= span[1]) continue;
      gone += span[1] - span[0] + 1;
      next++;
      n--;
      continue;
    }
    const line = doc.line(n);
    markers.push(new LineNumber(n - before - gone).range(line.from));
  }
  return RangeSet.of(markers, true);
}

/** The feature's side, which the field reads as it is made. */
const sideOf = Facet.define<NotesSide, NotesSide | undefined>({ combine: (values) => values[0] });

/** The field takes the notes and the files as the feature has them now. */
const setNotes = StateEffect.define<null>();

/** The feature's notes and files as they are now, the notes in the document's offsets. */
const taken = (state: EditorState): Pick<NotesValue, "notes" | "files"> => {
  const side = state.facet(sideOf);
  return {
    notes: side ? held(state.doc, readersCode(state).from, side) : [],
    files: side?.files() ?? [],
  };
};

/**
 * The hidden spans a change of `tr` touches (`reaches`): it enters the span, crosses an edge of
 * it, covers it or deletes a line break around it. A change that starts before the code is the
 * prefix's own, the only one the editor makes there, and touches none.
 */
const touched = (tr: Transaction, notes: readonly Held[]): Set<Held> => {
  const start = readersCode(tr.startState).from;
  const found = new Set<Held>();
  tr.changes.iterChangedRanges((from, to) => {
    if (from < start) return;
    for (const n of notes) if (n.kind === "hidden" && reaches({ from, to }, n)) found.add(n);
  });
  return found;
};

const field = StateField.define<NotesValue>({
  // The notes as the feature has them when the part is added: drawn from the editor's first frame.
  create: (state) => {
    const { notes, files } = taken(state);
    return drawn(state, notes, files);
  },
  update(value, tr) {
    let { notes, files } = value;
    let changed = false;
    if (tr.docChanged) {
      // Every change is made as it is. A span one touches is shown from then on: what is still
      // hidden is whole lines no change reached, with the line breaks around them.
      const shown = touched(tr, notes);
      notes = notes
        .filter((n) => !shown.has(n))
        .map((n) => {
          const from = tr.changes.mapPos(n.from, 1);
          return { ...n, from, to: Math.max(from, tr.changes.mapPos(n.to, -1)) };
        });
      changed = true;
    }
    // The code's start moved (the prefix changed): the feature has the notes by the code's own
    // lines, which no change of the prefix moves. A prefix where there was none is an insertion
    // at the code's start, as typing there is, and may have shown a span that starts the code.
    if (readersCode(tr.startState).from !== readersCode(tr.state).from) {
      ({ notes, files } = taken(tr.state));
      changed = true;
    }
    for (const effect of tr.effects)
      if (effect.is(setNotes)) {
        ({ notes, files } = taken(tr.state));
        changed = true;
      }
    return changed ? drawn(tr.state, notes, files) : value;
  },
  provide: (f) => [
    EditorView.decorations.from(f, (v) => v.deco),
    EditorView.atomicRanges.of((view) => view.state.field(f).hidden),
    lineNumberMarkers.from(f, (v) => v.numbers),
  ],
});

/** The code that lies under a note's number, in every editor of the page: the sheet draws no text there. */
const UNDER_NOTE = "pg-under-note";

/** Where the code ends for the numbers at the end of a line: three pixels before the first of them. */
const endBefore = (buttons: Iterable<Element>): number =>
  Math.min(
    ...[...buttons].map(
      (button) =>
        button.getBoundingClientRect().left -
        3 +
        Number.parseFloat(getComputedStyle(button, "::after").marginLeft),
    ),
  );

/** A number covers the end of a line that scrolls, so the cursor comes into view left of it (D227). */
const beforeNotes = EditorView.coveredMargins.of((view) => {
  if (view.lineWrapping) return null;
  const { node } = view.domAtPos(view.state.selection.main.head);
  const line = (node instanceof Element ? node : node.parentElement)?.closest(".cm-line");
  const buttons = line?.querySelectorAll(".pg-line-note-button") ?? [];
  return line && buttons.length > 0 ? { elt: line, right: endBefore(buttons) } : null;
});

/**
 * A line longer than its box runs under its note's number, which stands at the edge (D206): the
 * line's text ends before it, at a whole character (D227). A highlight of the browser's changes no
 * node and no measure of the line; where there is none, the number covers the code.
 */
const underNotes = ViewPlugin.fromClass(
  class {
    ranges: Range[] = [];
    readonly view: EditorView;
    readonly scrolled = () => this.measure();
    constructor(view: EditorView) {
      this.view = view;
      view.scrollDOM.addEventListener("scroll", this.scrolled, { passive: true });
      this.measure();
    }
    update(): void {
      this.measure();
    }
    measure(): void {
      if (typeof Highlight === "undefined") return;
      this.view.requestMeasure({
        key: this,
        read: (view) => {
          const found: Range[] = [];
          for (const button of view.contentDOM.querySelectorAll(".pg-line-note-button")) {
            const box = button.getBoundingClientRect();
            const left = endBefore([button]);
            const end = view.posAtDOM(button);
            if ((view.coordsAtPos(end, -1)?.right ?? 0) <= left) continue;
            const { from } = view.state.doc.lineAt(end);
            let at = Math.min(
              view.posAtCoords({ x: left, y: (box.top + box.bottom) / 2 }, false),
              end,
            );
            while (at > from && (view.coordsAtPos(at, -1)?.right ?? 0) > left) at--;
            const range = document.createRange();
            const { node, offset } = view.domAtPos(at, 1);
            range.setStart(node, offset);
            range.setEndBefore(button);
            found.push(range);
          }
          return found;
        },
        write: (found) => {
          this.clear();
          this.ranges = found;
          // Firefox has it since version 140; without it the text under a note is plain.
          if (!CSS.highlights) return;
          const all = CSS.highlights.get(UNDER_NOTE) ?? new Highlight();
          for (const range of found) all.add(range);
          if (found.length > 0) CSS.highlights.set(UNDER_NOTE, all);
        },
      });
    }
    clear(): void {
      const all = CSS.highlights?.get(UNDER_NOTE);
      for (const range of this.ranges) all?.delete(range);
      this.ranges = [];
    }
    destroy(): void {
      this.view.scrollDOM.removeEventListener("scroll", this.scrolled);
      this.clear();
    }
  },
);

const sameNotes = (a: readonly Held[], b: readonly Held[]): boolean =>
  a.length === b.length && a.every((n, i) => n.n === b[i]?.n && n.text === b[i]?.text);

/**
 * The part for one playground's feature. Its field takes the feature's notes as it is made, when
 * the code's start moves and each time the feature says they changed; in between it keeps them
 * where the changes moved them.
 */
export function notesPart(side: NotesSide): (context: EditorContext) => Extension {
  const plugin = ViewPlugin.define((view) => {
    addDefaultSheet(css);
    let gone = false;
    // The feature may say so while the editor updates: the notes are set after that update.
    const off = side.mounted(() =>
      queueMicrotask(() => {
        if (!gone) view.dispatch({ effects: setNotes.of(null) });
      }),
    );
    // The authors' notes as a list below the editor, for paper (D206).
    let listed: readonly Held[] = [];
    let list: HTMLElement | undefined;
    let unfollow: (() => void) | undefined;
    const write = () => {
      const buttons = side.buttons();
      const now = view.state.field(field).notes.filter((n) => n.kind === "note" && n.to > n.from);
      if (!buttons || (list && sameNotes(now, listed))) return;
      listed = now;
      list?.remove();
      list = buttons.list(now, view.dom);
      if (list) view.dom.after(list);
      if (list) unfollow ??= buttons.follow(view.dom);
    };
    queueMicrotask(() => {
      if (!gone) write();
    });
    return {
      update: (update) => {
        if (update.startState.field(field, false) !== update.state.field(field)) write();
      },
      destroy: () => {
        gone = true;
        off();
        unfollow?.();
        list?.remove();
      },
    };
  });
  return (context) => [
    sideOf.of(side),
    codeReader.of(context.readersCode),
    field,
    plugin,
    underNotes,
    beforeNotes,
  ];
}
