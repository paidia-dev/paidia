/**
 * Positions in the reader's code (docs/plan.md D69): every place that crosses
 * the host API is a `CodeRange`, with offsets and line/character, counted from
 * the reader's code and not from the document the package sees. Hidden code
 * (setup, prelude) is named by `part`, and positions then count within it.
 *
 * Items keep document positions (the package's own). `firstLine`, the line of
 * the document where the reader's code starts, converts between the two.
 */
import type { CodeRange, HiddenPart, RangeInput } from "../data/snapshot.ts";
import type { Position, Range } from "../protocol/index.ts";
import { offsetAt } from "../protocol/text.ts";
import type { FeatureHost } from "./model/feature.ts";

/** What the document is made of, as far as positions go. */
export interface DocumentLayout {
  /** Lines the documents of the cells this one builds on take before the setup (D92). */
  usesLines?: number | undefined;
  setup?: string | undefined;
  prelude?: string | undefined;
  /** The manifest's `document.terminator`: a line after each non-empty hidden part. */
  terminator?: string | undefined;
  code: string;
}

/**
 * A document's layout from its pieces: the model's setup, prelude and code (a hidden part's last
 * newline is no line of its own), the package's terminator, the lines the contributed parts take.
 */
export function layoutFrom(
  model: {
    readonly setup?: string | undefined;
    readonly prelude?: string | undefined;
    readonly code: string;
  },
  terminator: string | undefined,
  usesLines: number | undefined,
): DocumentLayout {
  return {
    setup: model.setup?.replace(/\n$/, ""),
    prelude: model.prelude?.replace(/\n$/, ""),
    terminator,
    usesLines,
    code: model.code,
  };
}

/** The layout of a playground's document now, read through a feature's host: `marks` and `lsp` convert the reader's ranges with it, as a site's feature can. */
export const layoutOf = (host: FeatureHost): DocumentLayout =>
  layoutFrom(
    host.model,
    host.package()?.manifest.document?.terminator,
    host.document.composed().usesLines,
  );

/** The position of an offset in a text. Offsets past the end are clamped. */
export function positionOf(text: string, offset: number): Position {
  const end = Math.max(0, Math.min(offset, text.length));
  let line = 0;
  let start = 0;
  for (;;) {
    const next = text.indexOf("\n", start);
    if (next === -1 || next >= end) break;
    line++;
    start = next + 1;
  }
  return { line, character: end - start };
}

/** A range in `text` from offsets, in both forms. */
export function codeRangeOf(text: string, from: number, to: number, part?: HiddenPart): CodeRange {
  const [a, b] = from <= to ? [from, to] : [to, from];
  const lo = Math.max(0, Math.min(a, text.length));
  const hi = Math.max(0, Math.min(b, text.length));
  return {
    from: lo,
    to: hi,
    start: positionOf(text, lo),
    end: positionOf(text, hi),
    ...(part ? { part } : {}),
  };
}

/** The text a range counts in: a hidden part, or the reader's code. */
function textOf(layout: DocumentLayout, part: HiddenPart | undefined): string {
  return part === "setup"
    ? (layout.setup ?? "")
    : part === "prelude"
      ? (layout.prelude ?? "")
      : layout.code;
}

/** A range a host passes in, in both forms. Throws a RangeError for one that is not in the text. */
export function resolveRange(input: RangeInput, layout: DocumentLayout): CodeRange {
  const text = textOf(layout, input.part);
  if ("from" in input && typeof input.from === "number" && typeof input.to === "number") {
    if (
      !Number.isInteger(input.from) ||
      !Number.isInteger(input.to) ||
      input.from < 0 ||
      input.to < 0
    )
      throw new RangeError(`a range needs offsets from 0, got ${input.from}..${input.to}`);
    return codeRangeOf(text, input.from, input.to, input.part);
  }
  const { start, end } = input as { start: Position; end: Position };
  return codeRangeOf(text, offsetAt(text, start), offsetAt(text, end), input.part);
}

/** Lines a hidden part takes in the document, its terminator line included. */
function blockLines(text: string | undefined, terminator: string | undefined): number {
  if (!text) return 0;
  return text.replace(/\n$/, "").split("\n").length + (terminator ? 1 : 0);
}

/** Where the reader's code starts in the document, in lines. */
export function firstLineOf(layout: DocumentLayout): number {
  return (
    (layout.usesLines ?? 0) +
    blockLines(layout.setup, layout.terminator) +
    blockLines(layout.prelude, layout.terminator)
  );
}

/**
 * An item's range, a place in the document the package saw, in code terms.
 * `firstLine` is the line where the code started in that document (default:
 * where it starts now). Lines above it lie in a hidden part, found by the
 * current layout.
 */
export function toCodeRange(
  range: Range,
  layout: DocumentLayout,
  firstLine: number = firstLineOf(layout),
): CodeRange {
  const uses = layout.usesLines ?? 0;
  const setupLines = blockLines(layout.setup, layout.terminator);
  const inCode = (p: Position) => p.line >= firstLine;
  if (inCode(range.start) || inCode(range.end)) {
    const at = (p: Position): Position =>
      inCode(p) ? { line: p.line - firstLine, character: p.character } : { line: 0, character: 0 };
    const text = layout.code;
    return codeRangeOf(text, offsetAt(text, at(range.start)), offsetAt(text, at(range.end)));
  }
  // Wholly hidden: the part its first line lies in.
  // Lines of the used cells' documents count as the start of the setup.
  const part: HiddenPart = range.start.line < uses + setupLines ? "setup" : "prelude";
  const base = part === "setup" ? uses : uses + setupLines;
  const text = textOf(layout, part);
  const rel = (p: Position): Position => ({
    line: Math.max(0, p.line - base),
    character: p.character,
  });
  return codeRangeOf(text, offsetAt(text, rel(range.start)), offsetAt(text, rel(range.end)), part);
}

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

/** A code range as a place in the document the package sees (what the editor's marks take). */
export function toDocumentRange(range: CodeRange, layout: DocumentLayout): Range {
  const uses = layout.usesLines ?? 0;
  const setupLines = blockLines(layout.setup, layout.terminator);
  const base =
    range.part === "setup"
      ? uses
      : range.part === "prelude"
        ? uses + setupLines
        : firstLineOf(layout);
  const at = (p: Position): Position => ({ line: p.line + base, character: p.character });
  return { start: at(range.start), end: at(range.end) };
}

/** Whether two ranges share a place: the same text, and offsets that overlap or touch inside one. */
export function codeRangesOverlap(a: CodeRange, b: CodeRange): boolean {
  if (a.part !== b.part) return false;
  if (a.from === a.to && b.from === b.to) return a.from === b.from;
  if (a.from === a.to) return a.from >= b.from && a.from < b.to;
  if (b.from === b.to) return b.from >= a.from && b.from < a.to;
  return a.from < b.to && b.from < a.to;
}
