/**
 * Items link to the playground's editor (docs/plan.md D39, D52, D69). Items
 * keep the package's document positions; the playground speaks in code terms.
 * This adapter converts between them with the snapshot's `firstLine`, the
 * line where the reader's code started in the document the items came from.
 */
import type { CodeRange, Range } from "../protocol/index.ts";
import type { Playground } from "../core/facade.ts";
import type { Linker } from "./items.tsx";

/**
 * A `Linker` for items of `pg`, drawn from a snapshot whose code started at
 * `firstLine()` of the document (default: where it starts now).
 */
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
  };
}
