// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { oneLine } from "./one-line.ts";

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
