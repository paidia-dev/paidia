/**
 * Bands on the parts of an output (docs/plan.md D90): a part that maps to a source range the page
 * numbered takes that band's colour and number. The ranges are in the code's lines as the run saw
 * them, so no text is read and what the reader typed since moves none of them.
 */
import type { Range } from "../protocol/index.ts";
import type { Linker } from "./linker.ts";
import { useMarksSheet } from "./marks-sheet.ts";

/** The band (1 to 8) of the first of `ranges` that is a numbered source range, if any. */
function bandOf(linker: Linker | undefined, ranges: readonly Range[]): number | undefined {
  const first = linker?.lineOffset?.() ?? 0;
  for (const r of ranges)
    for (const b of linker?.bands?.() ?? [])
      if (
        b.range.start.line === r.start.line - first &&
        b.range.start.character === r.start.character &&
        b.range.end.line === r.end.line - first &&
        b.range.end.character === r.end.character
      )
        return b.n;
  return undefined;
}

/** Puts the band's classes on `element`, or takes the old ones off. */
export function paint(
  element: Element,
  linker: Linker | undefined,
  ranges: readonly Range[],
): void {
  const band = bandOf(linker, ranges);
  const had = element.getAttribute("data-pg-band");
  if (had === (band === undefined ? null : String(band))) return;
  if (had !== null) element.classList.remove("pg-band", `pg-band-${had}`);
  if (band === undefined) element.removeAttribute("data-pg-band");
  else {
    useMarksSheet();
    element.setAttribute("data-pg-band", String(band));
    element.classList.add("pg-band", `pg-band-${band}`);
  }
}
