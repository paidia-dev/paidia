// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * How the columns of a table stand (docs/plan.md D194), in a pane as in a static copy: numbers at the
 * right, a short value whole, prose with room for some words. Read from the cells: the item says nothing of it.
 */
import type { KindData } from "../protocol/index.ts";

type Table = KindData<"application/vnd.playground.table+json">;

/** A number as a reader meets it: `-1,234.50`, `12 %`, `$3`, `640.00 EUR`. Its unit is one short word. */
const AMOUNT =
  /^([+\-\u2212]?)(\p{Sc}?)(\d+(?:,\d{3})*(?:\.\d+)?(?:e[+-]?\d+)?)([ \u00a0\u202f]?[^\d\s]{1,8})?$/iu;

/**
 * The numbers in a column that has nothing else but empty cells (`null` here), each alone or all with one
 * unit; undefined of any other column. `12 MB` beside `3 GB` is none: their order is not the numbers'.
 */
export function columnNumbers(rows: Table["rows"], column: number): (number | null)[] | undefined {
  let unit: string | undefined;
  const numbers: (number | null)[] = [];
  for (const row of rows) {
    const text = String(row[column] ?? "").trim();
    if (text === "") {
      numbers.push(null);
      continue;
    }
    const [, sign, before = "", digits, after = ""] = AMOUNT.exec(text) ?? [];
    unit ??= before + after;
    if (digits === undefined || unit !== before + after) return undefined;
    numbers.push(Number(digits.replaceAll(",", "")) * (sign === "" || sign === "+" ? 1 : -1));
  }
  return unit === undefined ? undefined : numbers;
}

/**
 * A short value of one piece in which a browser may break the line, as after the hyphens of a date. Not in a script
 * whose lines may end after any letter, or at words that no space parts: 24 of its letters would be a wide column.
 */
const WHOLE =
  /^(?=.*[\p{Pd}/?|!}])[^\s\p{Ideographic}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}\p{scx=Thai}\p{scx=Laoo}\p{scx=Khmr}\p{scx=Mymr}]{1,24}$/u;

/** The class of a column's head, and of a cell by its text. */
export function tableClasses({ columns, rows }: Table): {
  head(column: number): string | undefined;
  cell(column: number, text: string): string | undefined;
} {
  const numbers = columns.map((_, i) => columnNumbers(rows, i) !== undefined);
  const head = (column: number) => (numbers[column] ? "pg-number" : undefined);
  return {
    head,
    cell: (column, text) =>
      head(column) ?? (WHOLE.test(text) ? "pg-whole" : text.length > 24 ? "pg-prose" : undefined),
  };
}
