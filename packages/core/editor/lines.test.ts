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

  it("follow an edit around them; an edit into them or the line breaks around them shows them", () => {
    const hidden = new HiddenLines();
    hidden.add(text, 2, 2);
    const typed = "a!\nb\nc\nd\ne";
    expect(hidden.map(diffText(text, typed))).toBe(false);
    expect([...hidden.lines(typed)]).toEqual([2]);
    /** Whether the edit of `typed` to `edit` shows the hidden line: `map` says so. */
    const shows = (edit: string): boolean => {
      const again = new HiddenLines();
      again.add(typed, 2, 2);
      return again.map(diffText(typed, edit)) && again.size === 0;
    };
    // Joining line 1 with the hidden line 2, and typing into it, each reach it.
    for (const edit of ["a!\nb\nc\nd\ne".replace("b\nc", "bc"), "a!\nb\ncx\nd\ne", "a!\nb\nc\nde"])
      expect(shows(edit), edit).toBe(edit !== "a!\nb\nc\nde");
    // A change after the line, past the break that follows it, does not.
    expect(shows("a!\nb\nc\nX\ne")).toBe(false);
  });
});
