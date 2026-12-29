// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { columnNumbers, tableClasses } from "./table-columns.ts";

const numbers = (...cells: (string | number | boolean | null)[]) =>
  columnNumbers(
    cells.map((cell) => [cell]),
    0,
  );

describe("the columns of a table (D194)", () => {
  it("are of numbers where every cell that is not empty is one, alone or all with one unit", () => {
    expect(numbers(1, "-2.5", null, "", "1e3")).toEqual([1, -2.5, null, null, 1000]);
    expect(numbers("1,234.50 EUR", "\u00a0\u00a0-12.00 EUR")).toEqual([1234.5, -12]);
    expect(numbers("$3", "\u2212$12")).toEqual([3, -12]);
    expect(numbers("12%", "3%")).toEqual([12, 3]);
  });

  it("are of text where one is a word, a date, a version or of another unit", () => {
    for (const cells of [
      [1, "none"],
      ["2026-09-01"],
      ["1.2.3", "10.0.1"],
      ["12 MB", "3 GB"],
      ["3 of them are left"],
      [true, 1],
      [null, ""],
    ])
      expect(numbers(...cells), String(cells)).toBeUndefined();
  });

  it("say it at the head, keep a date whole, and give prose some width", () => {
    const { head, cell } = tableClasses({ columns: ["n", "s"], rows: [[1, "x"]] });
    expect([head(0), cell(0, "1"), head(1)]).toEqual(["pg-number", "pg-number", undefined]);
    const texts = [
      "2026-09-01",
      "Café-Bar",
      "Αθήνα–Πάτρα",
      "東京-大阪",
      "กรุงเทพ-พัทยา",
      "a b-c",
      "word",
      "/a/path/of/many/more/names",
      "It is a sentence, in words.",
    ];
    expect(texts.map((text) => cell(1, text))).toEqual([
      "pg-whole",
      "pg-whole",
      "pg-whole",
      undefined,
      undefined,
      undefined,
      undefined,
      "pg-prose",
      "pg-prose",
    ]);
  });
});
