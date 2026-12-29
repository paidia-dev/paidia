// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it, test } from "vitest";
import { linesBeside, oneLine } from "./one-line.ts";

describe("a name taken from an output (D185, D202)", () => {
  it("is one line without a mark that turns the direction and without a control", () => {
    expect(oneLine(" a\n b\t c ")).toBe("a b c");
    for (const mark of [
      "\u202a",
      "\u202b",
      "\u202c",
      "\u202d",
      "\u202e",
      "\u2066",
      "\u2067",
      "\u2068",
      "\u2069",
      "\u200e",
      "\u200f",
      "\u061c",
      "\u0001",
      "\u0007",
      "\u0085",
    ])
      expect(oneLine(`a${mark}b`), JSON.stringify(mark)).toBe("ab");
    // A joiner of a script is a letter's own.
    expect(oneLine("a\u200db")).toBe("a\u200db");
  });

  it("is cut at 300 characters, never in the middle of a pair", () => {
    expect(oneLine("x".repeat(400))).toHaveLength(300);
    expect(oneLine(`${"x".repeat(299)}\u{1f600}`)).toHaveLength(299);
  });
});

test("beside a picture stands what neither its name nor its areas say (D185, D268)", () => {
  const text = "Two qubits.\n\nThey are entangled.\nH on a\nCX on a, b\n";
  expect(linesBeside("A circuit", text)).toHaveLength(4);
  expect(linesBeside("Two qubits. They are entangled.", text)).toEqual(["H on a", "CX on a, b"]);
  // A name that is only the beginning of the line has not said it, nor has one with a longer word there.
  expect(linesBeside("Two", text)).toHaveLength(4);
  expect(linesBeside("Heap", "He")).toEqual(["He"]);
  const labels = ["H on a", "CX on a, b"];
  expect(linesBeside("Two qubits", text, labels)).toEqual(["They are entangled."]);
  // Two lines would be left, and the text would have holes.
  expect(linesBeside("A circuit", text, labels)).toHaveLength(4);
});
