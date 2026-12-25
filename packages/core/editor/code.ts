/**
 * Where the reader's code is in the editor's document (docs/plan.md D213). The document may hold other
 * text around it: before it the setup, the prelude and the cells it builds on (D49, D92), after it a
 * fixed text (D197). One field of the editor's state knows (`prefixExtension`), and all that asks reads
 * it here: nothing keeps the offset, since it moves when the prefix changes.
 *
 * An offset is of the document. What a reader is told of a place is `gutterNumber`, never the
 * document's own line, and a command that goes to a place first makes it visible (`showing`).
 */
import { type EditorState, Facet, StateEffect, type Text } from "@codemirror/state";
import { EditorView, GutterMarker, lineNumberMarkers } from "@codemirror/view";
import type { Position } from "../../protocol/index.ts";

/** Where the reader's code stands in an editor's document, as offsets of it. */
export interface ReadersCode {
  readonly from: number;
  readonly to: number;
  /** Where the line stands that the gutter numbers 1: a shown prelude's first (D197), else the code's. */
  readonly numberedFrom: number;
}

/**
 * How an editor's state says it: the built-in editor's field, or the function of a site's own
 * (`EditorContext.readersCode`), which each editor part gives. Without one the document is the code.
 */
export const codeReader = Facet.define<
  (state: EditorState) => ReadersCode,
  (state: EditorState) => ReadersCode
>({
  combine: (values) =>
    values[0] ?? (({ doc }) => ({ from: 0, to: doc.length, numberedFrom: 0 }) as const),
});

/** Where the reader's code is in `state`. */
export const readersCode = (state: EditorState): ReadersCode => state.facet(codeReader)(state);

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

/** The number of a line after hidden ones (D96), which are not counted. */
export class LineNumber extends GutterMarker {
  readonly number: number;
  constructor(number: number) {
    super();
    this.number = number;
  }
  override eq(other: LineNumber): boolean {
    return other.number === this.number;
  }
  override toDOM(): Node {
    return document.createTextNode(String(this.number));
  }
}

/** The number the gutter shows beside the line of `at`; undefined where it shows none. */
export function gutterNumber(state: EditorState, at: number): number | undefined {
  const line = state.doc.lineAt(at);
  if (hidden(state, at)) return undefined;
  for (const numbers of state.facet(lineNumberMarkers)) {
    let given: number | undefined;
    numbers.between(line.from, line.from, (_from, _to, marker) => {
      if (marker instanceof LineNumber) given = marker.number;
    });
    if (given !== undefined) return given;
  }
  const number = line.number - state.doc.lineAt(readersCode(state).numberedFrom).number + 1;
  return number > 0 ? number : undefined;
}

/** Unfolds or folds the setup, the prelude and the cells the code builds on. */
export const togglePrelude = StateEffect.define<boolean>();

/** Whether the line of `at` is one the editor leaves out: folded, or never shown. */
function hidden(state: EditorState, at: number): boolean {
  let found = false;
  for (const drawn of state.facet(EditorView.decorations))
    if (typeof drawn !== "function")
      drawn.between(at, at, (from, to, { spec }) => {
        // A replacement of whole lines. A widget between two lines takes no text.
        if (spec.block && to > from) found = true;
      });
  return found;
}

/**
 * The effects that make the place `at` visible, for the transaction that goes there: none if it is,
 * the unfolding of the code before the reader's if it is there. Undefined if nothing shows it, as a cell
 * that this one only reads (D201).
 */
export function showing(state: EditorState, at: number): StateEffect<unknown>[] | undefined {
  if (!hidden(state, at)) return [];
  const unfold = [togglePrelude.of(true)];
  return hidden(state.update({ effects: unfold }).state, at) ? undefined : unfold;
}
