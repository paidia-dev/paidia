// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Items link to the playground's editor (docs/plan.md D39, D52, D69, D118). Items keep the
 * package's document positions; the playground speaks in code terms. This adapter converts
 * between them with the snapshot's `firstLine`, the line where the reader's code started in the
 * document the items came from.
 */
import type { PlaygroundModel } from "../core/facade.ts";
import type { MarksApi } from "../core/features/marks.ts";
import { rangeHas, rangesOverlap } from "../core/ranges.ts";
import type { CodeRange } from "../data/snapshot.ts";
import type { Range } from "../protocol/index.ts";

/** What an item links to: the playground's document (D39). */
export interface Linker {
  /** Marks document ranges (none clears them); `scroll` brings the first into view. */
  show(ranges: readonly Range[], scroll?: boolean): void;
  /** The document position under the pointer in the editor, if any. */
  hovered(): { line: number; character: number } | undefined;
  /** The document position the reader went to last in the editor, with the pointer or the cursor (D268). */
  pointed?(): { line: number; character: number } | undefined;
  /** Lines of the document before the reader's code: places are shown from the code (D49). */
  lineOffset?(): number;
  /**
   * Lines of the document before the first line the reader sees: the prelude's too once it is shown
   * (D197).
   */
  numbered?(): number;
  /** The ranges an output links to now: a part overlapping one is marked too (D52). */
  linked?(): readonly Range[];
  /** The ranges the page marks: a part overlapping one is marked until they change (D52). */
  marked?(): readonly Range[];
  /** The bands of the code's source ranges, with `bands` on; none otherwise (D90). */
  bands?(): readonly { n: number; range: Range }[];
}

/**
 * A `Linker` for items of `pg`, drawn from a snapshot whose code started at `firstLine()` of the
 * document. What is linked, marked and hovered is the `marks` feature's (D90): the first item that
 * reads or links ranges asks for it, so a page whose items have none never loads it.
 */
export function linkerFor(pg: PlaygroundModel, firstLine: () => number | undefined): Linker {
  const base = (): number => firstLine() ?? pg.firstLine;
  const toDoc = (r: CodeRange): Range => ({
    start: { line: r.start.line + base(), character: r.start.character },
    end: { line: r.end.line + base(), character: r.end.character },
  });
  const placeOf = (r: CodeRange | undefined) =>
    r && r.part === undefined ? toDoc(r).start : undefined;
  let marks: Promise<MarksApi> | undefined;
  let api: MarksApi | undefined;
  const feature = (): Promise<MarksApi> => {
    marks ??= pg.feature("marks").then((found) => {
      api = found;
      return found;
    });
    return marks;
  };
  /** The snapshot's ranges, once the feature is asked for. */
  const read = () => {
    if (!marks) void feature().catch(() => {});
    return pg.snapshot;
  };
  return {
    show: (ranges, scroll) => {
      const code = ranges.map((r) => pg.toCodeRange(r, { firstLine: base() }));
      const options = { scroll: scroll ?? false };
      if (api) api.link(code, options);
      else
        void feature().then(
          (found) => found.link(code, options),
          () => {},
        );
    },
    hovered: () => placeOf(read().hovered),
    pointed: () => placeOf(read().pointed),
    lineOffset: base,
    numbered: () => {
      const { prelude } = pg.snapshot.fixed;
      return base() - (prelude ? prelude.text.split("\n").length : 0);
    },
    linked: () =>
      read()
        .linked.filter((r) => r.part === undefined)
        .map(toDoc),
    marked: () =>
      read()
        .marked.filter((r) => r.part === undefined)
        .map(toDoc),
    bands: () => pg.snapshot.bands,
  };
}

/**
 * The linker of what an item shows inside it (a step's items, a sound's words): `outer`, but once a part
 * there shows nothing any more, what the item itself is at stays marked, the ranges of `rest`.
 */
export const restingOn = (
  outer: Linker | undefined,
  rest: () => readonly Range[],
): Linker | undefined =>
  outer && {
    ...outer,
    show: (ranges, scroll) => outer.show(ranges.length > 0 ? ranges : rest(), scroll),
  };

/** Paints bands: a module of its own, loaded only on a page with bands. */
const BANDS = { load: () => import("./bands.ts").then((m) => m.paint) };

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
    void BANDS.load().then(
      (paint) => paint(element, linker, ranges),
      (error: unknown) => console.error("an output is shown without its bands:", error),
    );
}

/**
 * Whether a part with a range is linked now (the reader is `at` a place of it, or a part here or in another
 * output links to it) or marked by the page. The linker is read at the first range asked for and once for them
 * all; with no range it is not read, since that loads the `marks` feature.
 */
export function linkState(
  linker: Linker | undefined,
  at = (linker: Linker | undefined) => linker?.hovered(),
): Record<"linked" | "marked", (range: Range) => boolean> {
  const read = () => ({
    at: at(linker),
    linked: linker?.linked?.() ?? [],
    marked: linker?.marked?.() ?? [],
  });
  let state: ReturnType<typeof read> | undefined;
  const now = () => {
    state ??= read();
    return state;
  };
  return {
    linked: (range) => {
      const { at, linked } = now();
      return (!!at && rangeHas(range, at)) || linked.some((r) => rangesOverlap(r, range));
    },
    marked: (range) => now().marked.some((r) => rangesOverlap(r, range)),
  };
}
