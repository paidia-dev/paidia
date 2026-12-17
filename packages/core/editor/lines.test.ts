import { describe, expect, it } from "vitest";
import { diffText } from "../changes.ts";
import { HiddenLines, shownNumber } from "./lines.ts";

describe("hidden lines (D152)", () => {
  const text = "a\nb\nc\nd\ne";

  it("are lines by number, numbered over the lines shown, and shown again by their disposer", () => {
    const hidden = new HiddenLines();
    const show = hidden.add(text, 1, 2);
    hidden.add(text, 9, 12);
    expect([...hidden.lines(text)]).toEqual([1, 2]);
    expect([0, 1, 3, 4, 5].map((l) => shownNumber(hidden.lines(text), 5, l))).toEqual([
      1,
      undefined,
      2,
      3,
      undefined,
    ]);
    show();
    expect(hidden.lines(text).size).toBe(0);
  });

  it("follow an edit around them; an edit into them or the line breaks around them shows them again", () => {
    const hidden = new HiddenLines();
    hidden.add(text, 2, 2);
    const typed = "a!\nb\nc\nd\ne";
    const before = diffText(text, typed);
    expect(hidden.reached(before)).toBe(false);
    hidden.map(before);
    expect([...hidden.lines(typed)]).toEqual([2]);
    // Joining line 1 with the hidden line 2, and typing into it, each reach it.
    for (const edit of ["a!\nb\nc\nd\ne".replace("b\nc", "bc"), "a!\nb\ncx\nd\ne", "a!\nb\nc\nde"])
      expect(hidden.reached(diffText(typed, edit))).toBe(edit !== "a!\nb\nc\nde");
    // A change after the line, past the break that follows it, does not.
    expect(hidden.reached(diffText(typed, "a!\nb\nc\nX\ne"))).toBe(false);
    const into = diffText(typed, "a!\nb\ncx\nd\ne");
    hidden.map(into);
    expect(hidden.size).toBe(0);
  });
});
