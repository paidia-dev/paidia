import { describe, expect, it } from "vitest";
import {
  codeRangeOf,
  codeRangesOverlap,
  firstLineOf,
  resolveRange,
  toCodeRange,
  toDocumentRange,
} from "./code-range.ts";

const layout = {
  setup: "let a = 1",
  prelude: "let b = 2\nlet c = 3",
  terminator: ";;",
  code: "let d = 4\nd",
};

describe("code ranges", () => {
  it("gives both forms", () => {
    expect(codeRangeOf("ab\ncd", 1, 4)).toEqual({
      from: 1,
      to: 4,
      start: { line: 0, character: 1 },
      end: { line: 1, character: 1 },
    });
  });

  it("takes either form of input, and a hidden part", () => {
    expect(resolveRange({ from: 4, to: 9 }, layout)).toMatchObject({
      from: 4,
      to: 9,
      start: { line: 0, character: 4 },
    });
    expect(
      resolveRange({ start: { line: 1, character: 0 }, end: { line: 1, character: 1 } }, layout),
    ).toMatchObject({ from: 10, to: 11 });
    expect(resolveRange({ from: 0, to: 3, part: "prelude" }, layout)).toMatchObject({
      part: "prelude",
      end: { line: 0, character: 3 },
    });
    expect(() => resolveRange({ from: -1, to: 2 }, layout)).toThrow(RangeError);
  });

  it("counts the hidden parts, terminators included, in firstLine", () => {
    expect(firstLineOf(layout)).toBe(5);
    expect(firstLineOf({ code: "x" })).toBe(0);
  });

  it("converts an item's document range to code terms and back", () => {
    const doc = { start: { line: 6, character: 0 }, end: { line: 6, character: 1 } };
    const range = toCodeRange(doc, layout);
    expect(range).toMatchObject({ from: 10, to: 11, start: { line: 1, character: 0 } });
    expect(toDocumentRange(range, layout)).toEqual(doc);
  });

  it("uses the firstLine the snapshot recorded", () => {
    const doc = { start: { line: 2, character: 4 }, end: { line: 2, character: 5 } };
    expect(toCodeRange(doc, layout, 2)).toMatchObject({
      from: 4,
      to: 5,
      start: { line: 0, character: 4 },
    });
  });

  it("names the hidden part of a range above the code", () => {
    const inSetup = toCodeRange(
      { start: { line: 0, character: 4 }, end: { line: 0, character: 5 } },
      layout,
    );
    expect(inSetup).toMatchObject({ part: "setup", from: 4, to: 5 });
    const inPrelude = toCodeRange(
      { start: { line: 3, character: 0 }, end: { line: 3, character: 3 } },
      layout,
    );
    expect(inPrelude).toMatchObject({ part: "prelude", start: { line: 1, character: 0 } });
    expect(toDocumentRange(inPrelude, layout).start).toEqual({ line: 3, character: 0 });
  });

  it("counts the lines of the cells it builds on (D92) before the setup", () => {
    const built = { ...layout, usesLines: 4 };
    expect(firstLineOf(built)).toBe(firstLineOf(layout) + 4);
    const inPrelude = toCodeRange(
      { start: { line: 7, character: 0 }, end: { line: 7, character: 3 } },
      built,
    );
    expect(inPrelude).toMatchObject({ part: "prelude", start: { line: 1, character: 0 } });
    expect(toDocumentRange(inPrelude, built).start).toEqual({ line: 7, character: 0 });
    const inSetup = toCodeRange(
      { start: { line: 4, character: 4 }, end: { line: 4, character: 5 } },
      built,
    );
    expect(inSetup).toMatchObject({ part: "setup", from: 4, to: 5 });
    expect(toDocumentRange(inSetup, built).start).toEqual({ line: 4, character: 4 });
    // Wholly inside a used cell: counted as the first line of the setup.
    expect(
      toCodeRange({ start: { line: 1, character: 2 }, end: { line: 1, character: 5 } }, built),
    ).toMatchObject({ part: "setup", start: { line: 0, character: 2 } });
  });

  it("overlaps only within one text", () => {
    const a = codeRangeOf("hello world", 0, 5);
    expect(codeRangesOverlap(a, codeRangeOf("hello world", 3, 8))).toBe(true);
    expect(codeRangesOverlap(a, codeRangeOf("hello world", 5, 8))).toBe(false);
    expect(codeRangesOverlap(a, codeRangeOf("hello world", 2, 2))).toBe(true);
    expect(codeRangesOverlap(a, codeRangeOf("hello world", 3, 8, "setup"))).toBe(false);
  });
});
