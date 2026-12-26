// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { sortedRows } from "./long-table.ts";

describe("sortedRows (D194)", () => {
  const by = (cells: (string | number | boolean | null)[], down = false) =>
    sortedRows(
      cells.map((cell) => [cell]),
      { column: 0, down },
      "en",
    ).map((i) => cells[i]);

  it("takes numbers as numbers where the whole column is numbers, sent as text too", () => {
    expect(by([10, "9", "-1.5", 2e3, null, "1e1"])).toEqual(["-1.5", "9", 10, "1e1", 2e3, null]);
    expect(by([10, 9, "n/a", 100])).toEqual([10, 100, 9, "n/a"]);
    expect(by(["0x10", "9"])).toEqual(["0x10", "9"]);
  });

  it("puts what is missing last both ways, and keeps the order of what is equal", () => {
    expect(by([null, 1, 3, 2], true)).toEqual([3, 2, 1, null]);
    expect(by(["10", "", null, "9", "100"])).toEqual(["9", "10", "100", "", null]);
    expect(by(["10", "", null, "9", "100"], true)).toEqual(["100", "10", "9", "", null]);
    expect(by(["b", "", " ", "a"])).toEqual([" ", "a", "b", ""]);
    const rows = [["b", 1], ["a", 1], ["c", 0], ["short"]].map((row) => row.slice());
    expect(sortedRows(rows, { column: 1, down: true }, "en")).toEqual([0, 1, 2, 3]);
    expect(sortedRows(rows, { column: 1, down: false }, "en")).toEqual([2, 0, 1, 3]);
  });

  it("sorts words by the language of the page", () => {
    expect(by(["z", "ä", "a"])).toEqual(["a", "ä", "z"]);
    expect(sortedRows([["z"], ["ä"]], { column: 0, down: false }, "sv")).toEqual([0, 1]);
  });
});
