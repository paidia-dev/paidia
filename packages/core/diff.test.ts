// SPDX-License-Identifier: MIT OR Apache-2.0
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { diffLines, diffText } from "./diff.ts";

const show = (a: string, b: string) =>
  diffText(a, b).lines.map(
    (l) => `${l.kind === "same" ? " " : l.kind === "ins" ? "+" : "-"}${l.text}`,
  );

describe("diffText", () => {
  test("keeps what is common, deletions before insertions", () => {
    expect(show("a\nb\nc\nd", "a\nx\ny\nd")).toEqual([" a", "-b", "-c", "+x", "+y", " d"]);
    expect(show("a\nb", "a\nb")).toEqual([" a", " b"]);
    expect(show("", "x")).toEqual(["+x"]);
    expect(show("x\n", "")).toEqual(["-x"]);
  });

  test("finds the short script where the ends are not common", () => {
    expect(show("a\nb\nc\na\nb\nb\na", "c\nb\na\nb\na\nc")).toHaveLength(9);
    const found = diffText("a\nb\nc\na\nb\nb\na", "c\nb\na\nb\na\nc");
    expect(found.inserted + found.deleted).toBe(5);
  });

  test("numbers the lines of each side from 1", () => {
    expect(diffText("a\nb", "b\nc").lines).toEqual([
      { kind: "del", text: "a", a: 1 },
      { kind: "same", text: "b", a: 2, b: 1 },
      { kind: "ins", text: "c", b: 2 },
    ]);
  });

  test("past the limit the middle is replaced whole", () => {
    const found = diffLines(["a", "b", "c", "d"], ["w", "x", "y", "z"], 2);
    expect(found.deleted).toBe(4);
    expect(found.inserted).toBe(4);
  });

  test("the script rebuilds both texts", async () => {
    const lines = fc.array(fc.constantFrom("a", "b", "c", "d"), { maxLength: 40 });
    await fc.assert(
      fc.property(lines, lines, (a, b) => {
        const { lines: script } = diffLines(a, b);
        expect(script.filter((l) => l.kind !== "ins").map((l) => l.text)).toEqual(a);
        expect(script.filter((l) => l.kind !== "del").map((l) => l.text)).toEqual(b);
      }),
      { numRuns: 300 },
    );
  });
});
