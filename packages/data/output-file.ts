// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A file that is an output of another playground (docs/plan.md D262), the same for the page and for the build: the
 * last table that it shows, as CSV, since a program reads rows and no words about them; without a table what the
 * program printed, as a shell's `>` keeps it: no warnings and nothing of `stderr`, unless a part of the output is
 * named that holds them. Any other item is in it as its text (`itemsToText`).
 */
import { itemsToText } from "../protocol/items-text.ts";
import type { Item, KindData } from "../protocol/outputs.ts";
import { type Arranged, arrange, type Shown } from "../protocol/parts.ts";
import { tableCsv } from "./csv.ts";

const TABLE = "application/vnd.playground.table+json";

/** The one output that `name` stands for, or some of its parts; none for a name the package does not declare. */
export function outputNamed(declared: Arranged, name: string): Shown | undefined {
  const { shown, unknown } = arrange(declared, [name]);
  return shown.length === 1 && unknown.length === 0 ? shown[0] : undefined;
}

/** Whether an item is about the run and not what the program gave. */
const isAside = ({ kind, data }: Item): boolean =>
  kind === "application/vnd.playground.diagnostics+json" ||
  (kind === "text/x-ansi" && (data as KindData<"text/x-ansi">).stream === "stderr");

export function outputFile(shown: Shown, all: readonly Item[]): string {
  const items = shown.items(all);
  const table = items.findLast((item) => item.kind === TABLE);
  if (table) return tableCsv(table.data as KindData<typeof TABLE>, true).replaceAll("\r\n", "\n");
  return itemsToText(shown.parts ? items : items.filter((item) => !isAside(item)));
}
