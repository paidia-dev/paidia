/**
 * Many positions of the document the package sees as code ranges at once (docs/plan.md D95): what a
 * worker's `playground/checking` names, each range as `toCodeRange` gives it, with each text's
 * lines counted once. Only the `steps` feature imports it, so a page without stepping downloads
 * none of it.
 */
import type { CodeRange, HiddenPart } from "../data/snapshot.ts";
import type { Position, Range } from "../protocol/index.ts";
import { blockLines, type DocumentLayout, firstLineOf, textOf } from "./code-range.ts";

/** A text's lines, counted once: positions and offsets in it without a scan each (`toCodeRanges`). */
class Lines {
  readonly #text: string;
  /** Where each line starts. */
  readonly #starts: number[] = [0];

  constructor(text: string) {
    this.#text = text;
    for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1))
      this.#starts.push(i + 1);
  }

  /** As `offsetAt(text, p)`. */
  offset(p: Position): number {
    const starts = this.#starts;
    const line = Math.max(0, p.line);
    if (line >= starts.length) return this.#text.length;
    const start = starts[line] as number;
    const end = line + 1 < starts.length ? (starts[line + 1] as number) - 1 : this.#text.length;
    return Math.min(start + Math.max(0, p.character), end);
  }

  /** As `positionOf(text, offset)`. */
  position(offset: number): Position {
    const end = Math.max(0, Math.min(offset, this.#text.length));
    const starts = this.#starts;
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((starts[mid] as number) <= end) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo, character: end - (starts[lo] as number) };
  }

  /** As `codeRangeOf(text, from, to, part)`. */
  range(from: number, to: number, part?: HiddenPart): CodeRange {
    const [a, b] = from <= to ? [from, to] : [to, from];
    const lo = Math.max(0, Math.min(a, this.#text.length));
    const hi = Math.max(0, Math.min(b, this.#text.length));
    return {
      from: lo,
      to: hi,
      start: this.position(lo),
      end: this.position(hi),
      ...(part ? { part } : {}),
    };
  }
}

/**
 * Many ranges at once, each as `toCodeRange` gives it, with each text's lines counted once: the
 * cost is the code's length and the ranges' count, not their product (a worker's
 * `playground/checking`, D95).
 */
export function toCodeRanges(
  ranges: readonly Range[],
  layout: DocumentLayout,
  firstLine: number = firstLineOf(layout),
): CodeRange[] {
  const uses = layout.usesLines ?? 0;
  const setupLines = blockLines(layout.setup, layout.terminator);
  const texts = new Map<HiddenPart | undefined, Lines>();
  const linesOf = (part: HiddenPart | undefined): Lines => {
    const known = texts.get(part);
    if (known) return known;
    const lines = new Lines(textOf(layout, part));
    texts.set(part, lines);
    return lines;
  };
  const inCode = (p: Position) => p.line >= firstLine;
  return ranges.map((range) => {
    if (inCode(range.start) || inCode(range.end)) {
      const at = (p: Position): Position =>
        inCode(p)
          ? { line: p.line - firstLine, character: p.character }
          : { line: 0, character: 0 };
      const lines = linesOf(undefined);
      return lines.range(lines.offset(at(range.start)), lines.offset(at(range.end)));
    }
    const part: HiddenPart = range.start.line < uses + setupLines ? "setup" : "prelude";
    const base = part === "setup" ? uses : uses + setupLines;
    const rel = (p: Position): Position => ({
      line: Math.max(0, p.line - base),
      character: p.character,
    });
    const lines = linesOf(part);
    return lines.range(lines.offset(rel(range.start)), lines.offset(rel(range.end)), part);
  });
}
