// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A table as CSV (RFC 4180), as Copy and Download write one (docs/plan.md D194): commas, CRLF, the
 * columns first. `null` is an empty cell and an empty text `""`, as PostgreSQL writes them (D236): a
 * spreadsheet leaves the first out of its sums, and a program that reads the file can tell the two.
 *
 * A spreadsheet that opens the file runs a cell that begins like a formula, and a program's text is
 * nobody's word: an apostrophe goes before `=`, `+`, `-` and `@` (their full-width forms too) where a
 * text cell begins, and where a line, a tab or a semicolon in it does, at which some spreadsheets cut a
 * cell in two. A number is written as it is, one that the program sent as text too.
 */
import { NUMERAL } from "./numeral.ts";
import type { KindData } from "../protocol/outputs.ts";

type Table = KindData<"application/vnd.playground.table+json">;

const FORMULA = /(^|[;\t\r\n])(?=[=+\-@\uff1d\uff0b\uff0d\uff20])/g;

function cell(value: Table["rows"][number][number], exact: boolean): string {
  if (value === null) return "";
  const text = String(value);
  const plain =
    exact || typeof value !== "string" || NUMERAL.test(text) ? text : text.replace(FORMULA, "$1'");
  return plain === "" || /[",;\t\r\n]|^\s|\s$/.test(plain)
    ? `"${plain.replaceAll('"', '""')}"`
    : plain;
}

/** `exact`: for a program that reads it, each cell is as it is. */
export function tableCsv(
  { columns, rows }: Pick<Table, "columns" | "rows">,
  exact = false,
): string {
  return [columns, ...rows]
    .map((row) => `${row.map((value) => cell(value, exact)).join(",")}\r\n`)
    .join("");
}
