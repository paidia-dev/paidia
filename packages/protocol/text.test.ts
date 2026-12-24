// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { offsetAt, positionAt } from "./text.ts";

const TEXT = "a\tb\r\n\u{1f600}é→x\n\nend";
const at = (line: number, character: number) => ({ line, character });

describe("positionAt", () => {
  it("is the inverse of offsetAt, past a tab, a CRLF and an emoji", () => {
    for (let offset = 0; offset <= TEXT.length; offset++)
      expect(offsetAt(TEXT, positionAt(TEXT, offset))).toBe(offset);
    expect(positionAt(TEXT, TEXT.indexOf("é"))).toEqual(at(1, 2));
    expect([-1, 99].map((offset) => positionAt(TEXT, offset))).toEqual([at(0, 0), at(3, 3)]);
    expect(positionAt("", 0)).toEqual(at(0, 0));
  });

  it("takes an offset in bytes of UTF-8, and gives LSP's position", () => {
    const bytes = (before: string) => new TextEncoder().encode(before).length;
    for (let offset = 0; offset <= TEXT.length; offset++) {
      if (/[\ud800-\udbff]/.test(TEXT[offset - 1] ?? "")) continue;
      const got = positionAt(TEXT, bytes(TEXT.slice(0, offset)), { unit: "utf-8" });
      expect(got).toEqual(positionAt(TEXT, offset));
    }
    // Inside the emoji's four bytes it is at its start.
    expect(positionAt("x\u{1f600}", 3, { unit: "utf-8" })).toEqual(at(0, 1));
    expect(positionAt(TEXT, 999, { unit: "utf-8" })).toEqual(at(3, 3));
  });
});
