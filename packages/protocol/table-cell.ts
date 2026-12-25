// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What a cell of a table says (docs/protocol.md §5.3, docs/plan.md D236), wherever one is drawn or
 * printed: a pane, a static copy, `itemsToText`, Markdown. CSV has a rule of its own (`data/csv.ts`).
 */
import type { KindData } from "./outputs.ts";

type Table = KindData<"application/vnd.playground.table+json">;

/**
 * The text of a cell. `word` is the table's `null`: what a cell without a value says, which is empty
 * without one. A text that is the same word stands in quotes, as SQL's CSV has it, so that the two differ
 * for whoever reads, hears or copies them.
 */
export function tableCell(cell: Table["rows"][number][number], word: string | undefined): string {
  if (cell === null) return word ?? "";
  const text = String(cell);
  return word !== undefined && text.replaceAll('"', "") === word
    ? `"${text.replaceAll('"', '""')}"`
    : text;
}
