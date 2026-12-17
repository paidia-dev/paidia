import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyTextChanges, checkChanges, diffText } from "./changes.ts";

describe("text changes", () => {
  it("apply against the text before the set", () => {
    expect(
      applyTextChanges("let x = 1", [
        { from: 0, to: 3, insert: "const" },
        { from: 8, to: 9, insert: "42" },
      ]),
    ).toBe("const x = 42");
    expect(applyTextChanges("ab", [{ from: 1, to: 1, insert: "-" }])).toBe("a-b");
    expect(applyTextChanges("ab", [])).toBe("ab");
  });

  it("refuse a set out of order, overlapping, past the end or malformed", () => {
    expect(() =>
      checkChanges(
        [
          { from: 4, to: 5, insert: "" },
          { from: 0, to: 1, insert: "" },
        ],
        9,
      ),
    ).toThrow(RangeError);
    expect(() =>
      checkChanges(
        [
          { from: 0, to: 3, insert: "" },
          { from: 2, to: 4, insert: "" },
        ],
        9,
      ),
    ).toThrow(RangeError);
    expect(() => checkChanges([{ from: 0, to: 10, insert: "" }], 9)).toThrow(RangeError);
    expect(() => checkChanges([{ from: 3, to: 2, insert: "" }], 9)).toThrow(RangeError);
    expect(() => checkChanges([{ from: 0.5, to: 1, insert: "" }], 9)).toThrow(RangeError);
    expect(() =>
      checkChanges([{ from: 0, to: 1, insert: 1 } as unknown as { from: 0; to: 1; insert: "" }], 9),
    ).toThrow(RangeError);
    // Two insertions at one place are allowed: neither overlaps the other.
    expect(() =>
      checkChanges(
        [
          { from: 1, to: 1, insert: "a" },
          { from: 1, to: 1, insert: "b" },
        ],
        2,
      ),
    ).not.toThrow();
  });

  it("diff to one change that turns the old text into the new", () => {
    fc.assert(
      fc.property(fc.string({ unit: "grapheme" }), fc.string({ unit: "grapheme" }), (a, b) => {
        const changes = diffText(a, b);
        expect(applyTextChanges(a, changes)).toBe(b);
        expect(changes.length).toBe(a === b ? 0 : 1);
      }),
    );
    expect(diffText("let x = 1", "let x = 2")).toEqual([{ from: 8, to: 9, insert: "2" }]);
  });

  it("diff without splitting a surrogate pair", () => {
    // 😀 and 😁 share their high surrogate.
    const [change] = diffText("a😀b", "a😁b");
    expect(change).toEqual({ from: 1, to: 3, insert: "😁" });
  });
});
