/**
 * Fixed code in CodeMirror (docs/plan.md D197): the prelude's lines before the reader's code and
 * the text after it, both lines of the editor's document that the guard keeps (`prefixGuard`). The
 * text after the code is the document's tail, `tailLength` characters at its end, so the language
 * server's errors, hover and definitions land on it as on any line, and one set of line numbers,
 * wrapping and scrolling is CodeMirror's own.
 */
import { type EditorState, Facet, type Range, RangeSet, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  GutterMarker,
  gutterLineClass,
} from "@codemirror/view";

/** The class of each fixed line and of its number's cell in the gutter. */
export const FIXED_LINE = "pg-fixed-line";

/**
 * How many characters at the document's end are the fixed text after the reader's code, its line
 * break first (0: none). The reader's code ends where they start.
 */
export const tailLength = Facet.define<number, number>({ combine: (values) => values[0] ?? 0 });

/** Where the reader's code ends in `state`'s document: the start of the fixed text after it. */
export const codeEndOf = (state: EditorState): number => state.doc.length - state.facet(tailLength);

/** A fixed line's cell of the gutter: the same ground as the line. */
class FixedGutter extends GutterMarker {
  override elementClass = FIXED_LINE;
}
const gutterMark = new FixedGutter();

/**
 * The decorations of the fixed lines (`from` to `to`: whole lines of the document), as lines of
 * their own.
 */
export function fixedLines(state: EditorState, from: number, to: number): Range<Decoration>[] {
  const lines: Range<Decoration>[] = [];
  for (let at = from; at < to; ) {
    const line = state.doc.lineAt(at);
    lines.push(Decoration.line({ class: FIXED_LINE }).range(line.from));
    at = line.to + 1;
  }
  return lines;
}

/** The gutter's cells of those lines: the same ground as the lines. */
export function fixedCells(state: EditorState, from: number, to: number): RangeSet<GutterMarker> {
  const cells: Range<GutterMarker>[] = [];
  for (let at = from; at < to; ) {
    const line = state.doc.lineAt(at);
    cells.push(gutterMark.range(line.from));
    at = line.to + 1;
  }
  return RangeSet.of(cells, true);
}

interface Marked {
  readonly lines: DecorationSet;
  readonly cells: RangeSet<GutterMarker>;
}

/** The marks of the tail's lines: from the line after the code's last to the document's end. */
function markedTail(state: EditorState): Marked {
  const end = codeEndOf(state);
  const from = state.doc.lineAt(end).to + 1;
  return {
    lines: Decoration.set(fixedLines(state, from, state.doc.length + 1), true),
    cells: fixedCells(state, from, state.doc.length + 1),
  };
}

/**
 * The text after the code as fixed lines (D197): `length` characters at the document's end (the
 * line break before it included), drawn on the fixed ground with their gutter cells.
 */
export function tailExtension(length: number) {
  const field = StateField.define<Marked>({
    create: markedTail,
    update: (value, tr) => (tr.docChanged || tr.reconfigured ? markedTail(tr.state) : value),
    provide: (f) => [
      EditorView.decorations.from(f, (v) => v.lines),
      gutterLineClass.from(f, (v) => v.cells),
    ],
  });
  return [tailLength.of(length), field];
}
