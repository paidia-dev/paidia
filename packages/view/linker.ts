// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Items link to the playground's editor (docs/plan.md D39, D52, D69, D118). Items keep the
 * package's document positions; the playground speaks in code terms. This adapter converts
 * between them with the snapshot's `firstLine`, the line where the reader's code started in the
 * document the items came from.
 */
import type { Playground } from "../core/facade.ts";
import { rangeHas, rangesOverlap } from "../core/ranges.ts";
import type { CodeRange } from "../data/snapshot.ts";
import type { Range } from "../protocol/index.ts";

/** What an item links to: the playground's document (D39). */
export interface Linker {
  /** Marks document ranges (none clears them); `scroll` brings the first into view. */
  show(ranges: readonly Range[], scroll?: boolean): void;
  /** The document position under the pointer in the editor, if any. */
  hovered(): { line: number; character: number } | undefined;
  /** Lines of the document before the reader's code: places are shown from the code (D49). */
  lineOffset?(): number;
  /** The ranges an output links to now: a part overlapping one is marked too (D52). */
  linked?(): readonly Range[];
  /** The ranges the page marks: a part overlapping one is marked until they change (D52). */
  marked?(): readonly Range[];
  /** The bands of the code's source ranges, with `bands` on; none otherwise (D90). */
  bands?(): readonly { n: number; range: Range }[];
}

/** A `Linker` for items of `pg`, drawn from a snapshot whose code started at `firstLine()` of the document. */
export function linkerFor(pg: Playground, firstLine: () => number | undefined): Linker {
  const base = (): number => firstLine() ?? pg.firstLine;
  const toDoc = (r: CodeRange): Range => ({
    start: { line: r.start.line + base(), character: r.start.character },
    end: { line: r.end.line + base(), character: r.end.character },
  });
  return {
    show: (ranges, scroll) =>
      pg.link(
        ranges.map((r) => pg.toCodeRange(r, { firstLine: base() })),
        { scroll: scroll ?? false },
      ),
    hovered: () => {
      const h = pg.hovered;
      return h && h.part === undefined ? toDoc(h).start : undefined;
    },
    lineOffset: base,
    linked: () => pg.linked.filter((r) => r.part === undefined).map(toDoc),
    marked: () => pg.marked.filter((r) => r.part === undefined).map(toDoc),
    bands: () => pg.snapshot.bands,
  };
}

/**
 * Gives a part of an output the colour and number of its band, or takes them off (D90). The
 * work is a module of its own: a page with no bands never loads it.
 */
export function paintBand(
  element: Element,
  linker: Linker | undefined,
  ranges: readonly Range[],
): void {
  if (linker?.bands?.().length || element.hasAttribute("data-pg-band"))
    void import("./bands.ts").then((m) => m.paint(element, linker, ranges));
}

/** Whether a part with `range` is linked now (hover, here or in another output) or marked by the page. */
export function linkState(
  linker: Linker | undefined,
  range: Range,
): { linked: boolean; marked: boolean } {
  const hovered = linker?.hovered();
  return {
    linked:
      (!!hovered && rangeHas(range, hovered)) ||
      (linker?.linked?.() ?? []).some((r) => rangesOverlap(r, range)),
    marked: (linker?.marked?.() ?? []).some((r) => rangesOverlap(r, range)),
  };
}
