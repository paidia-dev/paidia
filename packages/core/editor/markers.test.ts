import { EditorState } from "@codemirror/state";
import { type DecorationSet, EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { createMarks } from "./markers.ts";

const { marksExtension, setMarks } = createMarks({
  view: undefined as never,
  slot: undefined as never,
  start: () => 0,
  t: (key) => key,
});

const words = { inserted: "inserted", deleted: "deleted", marked: "marked" };

/** The decorations the state draws, as `class@from-to`. */
const drawn = (state: EditorState): string[] => {
  const out: string[] = [];
  for (const source of state.facet(EditorView.decorations)) {
    const set = source as DecorationSet;
    for (const iter = set.iter(); iter.value; iter.next()) {
      const cls = (iter.value.spec as { class?: string }).class;
      if (cls) out.push(`${cls}@${iter.from}-${iter.to}`);
    }
  }
  return out.sort();
};

/** The hidden words, as `text@place`. */
const said = (state: EditorState): string[] =>
  state.facet(EditorView.decorations).flatMap((source) => {
    const out: string[] = [];
    for (const iter = (source as DecorationSet).iter(); iter.value; iter.next()) {
      const { widget } = iter.value.spec as { widget?: { text?: string } };
      if (widget?.text) out.push(`${widget.text}@${iter.from}`);
    }
    return out;
  });

const start = (doc: string) =>
  EditorState.create({ doc, extensions: [marksExtension({ start: () => 0, words: () => words })] });

describe("editor marks", () => {
  it("draws lines and words, and moves them with an edit", () => {
    let state = start("one\ntwo\nthree");
    state = state.update({
      effects: setMarks.of({
        markers: [{ lines: [2, 2], type: "ins" }, { text: "th" }],
      }),
    }).state;
    expect(drawn(state)).toEqual(["pg-line-ins@4-4", "pg-word-mark@8-10"]);
    // Each is said before its text, for a screen reader.
    expect(said(state)).toEqual(["inserted: @4", "marked: @8"]);
    // Text typed above shifts both.
    state = state.update({ changes: { from: 0, insert: "zero\n" } }).state;
    expect(drawn(state)).toEqual(["pg-line-ins@9-9", "pg-word-mark@13-15"]);
    // A word that is gone is dropped, a line that is deleted leaves.
    state = state.update({ changes: { from: 5, to: 13 } }).state;
    expect(drawn(state).filter((d) => d.startsWith("pg-line-ins"))).toEqual([]);
    expect(drawn(state).filter((d) => d.startsWith("pg-word-mark"))).toEqual(["pg-word-mark@5-7"]);
  });

  it("keeps what a later spec leaves out", () => {
    let state = start("a\nb");
    state = state.update({
      effects: setMarks.of({ markers: [{ lines: [1, 1], type: "del" }] }),
    }).state;
    state = state.update({
      effects: setMarks.of({
        bands: [
          { n: 2, range: { start: { line: 1, character: 0 }, end: { line: 1, character: 1 } } },
        ],
      }),
    }).state;
    expect(drawn(state)).toEqual(["pg-band pg-band-2@2-3", "pg-line-del@0-0"]);
    state = state.update({ effects: setMarks.of(null) }).state;
    expect(drawn(state)).toEqual([]);
  });
});
