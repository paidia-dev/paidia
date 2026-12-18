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
export function textOf(layout: DocumentLayout, part: HiddenPart | undefined): string {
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
export function blockLines(text: string | undefined, terminator: string | undefined): number {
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
