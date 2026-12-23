/** The selection after an edit that replaces what is selected, on states with no view. */
import { EditorSelection, EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { upright } from "./selection.ts";

describe("the selection after somebody else's edit", () => {
  const state = EditorState.create({ doc: "abcdefgh", selection: EditorSelection.single(5, 2) });
  const replaced = (from: number, to: number, insert: string) => {
    const made = upright([state.update({ changes: { from, to, insert } })]);
    const next = (made.at(-1) as (typeof made)[number]).state;
    const typed = next.update(next.replaceSelection("!")).state;
    return [made.length, typed.doc.toString()];
  };

  it("is a cursor in front of what replaced all of it, and the reader types on", () => {
    expect(replaced(1, 6, "XYZ")).toEqual([2, "a!XYZgh"]);
  });

  it("is what is left of it otherwise, or what stands exactly there", () => {
    expect(replaced(2, 5, "XYZ")).toEqual([1, "ab!fgh"]);
    expect(replaced(1, 3, "XYZ")).toEqual([1, "aXYZ!fgh"]);
    expect(replaced(1, 6, "")).toEqual([1, "a!gh"]);
    expect(replaced(6, 8, "XYZ")).toEqual([1, "ab!fXYZ"]);
  });
});
