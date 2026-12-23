import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  applyTextChanges,
  checkChanges,
  composeChanges,
  diffText,
  lineFeedChanges,
  type TextChange,
} from "./changes.ts";
import { dedent, lineFeeds } from "./dedent.ts";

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

  it("diff to one change that turns the old text into the new", async () => {
    await fc.assert(
      fc.property(fc.string({ unit: "grapheme" }), fc.string({ unit: "grapheme" }), (a, b) => {
        const changes = diffText(a, b);
        expect(applyTextChanges(a, changes)).toBe(b);
        expect(changes.length).toBe(a === b ? 0 : 1);
      }),
    );
    expect(diffText("let x = 1", "let x = 2")).toEqual([{ from: 8, to: 9, insert: "2" }]);
  });

  it("compose two sets into one on the text before both", async () => {
    // A valid set on `text`: sorted cuts, each pair a change.
    const set = (text: string) =>
      fc
        .tuple(
          fc.uniqueArray(fc.nat({ max: text.length }), { maxLength: 6 }),
          fc.array(fc.string({ maxLength: 3 }), { minLength: 3, maxLength: 3 }),
        )
        .map(([cuts, inserts]) => {
          const sorted = [...cuts].sort((a, b) => a - b);
          const changes: TextChange[] = [];
          for (let i = 0; i + 1 < sorted.length; i += 2)
            changes.push({
              from: sorted[i] as number,
              to: sorted[i + 1] as number,
              insert: inserts[(i / 2) % 3] as string,
            });
          return changes;
        });
    await fc.assert(
      fc.property(
        fc.string({ maxLength: 12 }).chain((text) =>
          set(text).chain((first) => {
            const middle = applyTextChanges(text, first);
            return set(middle).map((second) => ({ text, first, second }));
          }),
        ),
        ({ text, first, second }) => {
          const after = applyTextChanges(applyTextChanges(text, first), second);
          const both = composeChanges(first, second, after);
          checkChanges(both, text.length);
          expect(applyTextChanges(text, both)).toBe(after);
        },
      ),
      { numRuns: 500 },
    );
    // Typing "a" then "b" after it: one insertion at the old place.
    expect(
      composeChanges([{ from: 2, to: 2, insert: "a" }], [{ from: 3, to: 3, insert: "b" }], "xyab"),
    ).toEqual([{ from: 2, to: 2, insert: "ab" }]);
  });

  it("diff without splitting a surrogate pair", () => {
    // 😀 and 😁 share their high surrogate.
    const [change] = diffText("a😀b", "a😁b");
    expect(change).toEqual({ from: 1, to: 3, insert: "😁" });
  });
});

describe("line breaks of a text and of changes (D38)", () => {
  it("become one kind: \\r\\n and \\r are \\n", () => {
    expect(lineFeeds("a\r\nb\rc\nd\r\r\n")).toBe("a\nb\nc\nd\n\n");
    expect(lineFeeds("a\nb")).toBe("a\nb");
    expect(dedent("\r\n  a\r\n    b\r\n  \r\n")).toBe("a\n  b");
  });

  it("changes make the text they would have made, with one kind of line break", async () => {
    const text = (...units: string[]) =>
      fc.array(fc.constantFrom(...units), { maxLength: 8 }).map((parts) => parts.join(""));
    await fc.assert(
      fc.property(
        text("a", "\n"),
        fc.array(fc.tuple(fc.nat(3), fc.nat(2), text("b", "\r", "\n"))),
        (code, steps) => {
          const changes: TextChange[] = [];
          let at = 0;
          for (const [skip, take, insert] of steps) {
            const from = Math.min(at + skip, code.length);
            at = Math.min(from + take, code.length);
            changes.push({ from, to: at, insert });
          }
          const made = lineFeedChanges(code, changes);
          expect(applyTextChanges(code, made)).toBe(lineFeeds(applyTextChanges(code, changes)));
          expect(made.map((c) => [c.from, c.to])).toEqual(changes.map((c) => [c.from, c.to]));
        },
      ),
      { numRuns: 1000 },
    );
    expect(() => lineFeedChanges("a", [{ from: 0, to: 2, insert: "\r" }])).toThrow(RangeError);
  });
});
