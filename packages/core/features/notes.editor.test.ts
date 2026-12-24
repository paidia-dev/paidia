/**
 * The `notes` feature's part of the editor (docs/plan.md D96), on a CodeMirror state with no view:
 * what it draws from the notes the feature has as it is added, how those follow an edit, which
 * hidden spans a change shows, and the gutter's numbers past one.
 */
import {
  type ChangeSpec,
  EditorState,
  StateEffect,
  StateField,
  Transaction,
} from "@codemirror/state";
import { type DecorationSet, EditorView, lineNumberMarkers } from "@codemirror/view";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyTextChanges } from "../changes.ts";
import type { EditorContext } from "../model/feature.ts";
import type { NoteFile, NotesSide, PlacedNote } from "./notes.ts";
import type { NoteButtons } from "./notes.button.ts";
import { notesPart } from "./notes.editor.ts";

const at = (line: number, character: number) => ({ line, character });

/** What a part is called with, the reader's code from `from` to the document's end. */
const context = (from: number): EditorContext => ({
  readersCode: ({ doc }) => ({
    from: Math.min(from, doc.length),
    to: doc.length,
    numberedFrom: from,
  }),
  disabled: new Set(),
  rung: "basic",
});

/** A side that gives these notes, the code starting at `codeStart` of the document. */
function start(doc: string, notes: readonly PlacedNote[], codeStart = 0, files: NoteFile[] = []) {
  const side: NotesSide = {
    notes: () => notes,
    files: () => files,
    mounted: () => () => {},
    fixed: () => ({}),
    buttons: () => undefined,
  };
  const part = notesPart(side)(context(codeStart));
  return EditorState.create({ doc, extensions: part });
}

/** What the state draws: `what@from-to`, a box by its kind and text. */
const drawn = (state: EditorState): string[] => {
  const out: string[] = [];
  for (const source of state.facet(EditorView.decorations)) {
    const set = (
      typeof source === "function" ? source(undefined as never) : source
    ) as DecorationSet;
    for (const iter = set.iter(); iter.value; iter.next()) {
      const spec = iter.value.spec as {
        class?: string;
        widget?: { kind?: string; text?: string; file?: NoteFile; note?: PlacedNote };
      };
      const widget = spec.widget;
      const what =
        spec.class ??
        (widget?.file
          ? `file:${widget.file.name}`
          : widget?.note
            ? `note:${widget.note.text}`
            : widget
              ? `${widget.kind}:${widget.text}`
              : "hidden");
      out.push(`${what}@${iter.from}-${iter.to}`);
    }
  }
  return out.sort();
};

/** The hidden spans the state draws, in order: `hidden@from-to`. */
const hiddenIn = (state: EditorState): string[] =>
  drawn(state)
    .filter((what) => what.startsWith("hidden@"))
    .sort((a, b) => Number.parseInt(a.slice(7), 10) - Number.parseInt(b.slice(7), 10));

/**
 * The state after `changes` in one transaction: with the user event `by`, as a site's edit
 * (`site`: no user event) or as a remote one (`remote`).
 */
const made = (state: EditorState, changes: ChangeSpec, by: string): EditorState =>
  state.update({
    changes,
    ...(by === "site"
      ? {}
      : by === "remote"
        ? { annotations: Transaction.remote.of(true) }
        : { userEvent: by }),
  }).state;

/** The numbers the gutter shows in place of its own, by line. */
const numbers = (state: EditorState): string[] => {
  const out: string[] = [];
  for (const set of state.facet(lineNumberMarkers))
    for (const iter = set.iter(); iter.value; iter.next())
      out.push(
        `${state.doc.lineAt(iter.from).number}:${(iter.value as unknown as { number: string }).number}`,
      );
  return out;
};

describe("the notes in the editor (D96)", () => {
  it("draws a box after its line and a highlight from the first frame, and moves them with an edit", () => {
    let state = start("one\ntwo\nthree", [
      { kind: "hover", start: at(1, 1), end: at(1, 1), text: "a type" },
      { kind: "highlight", start: at(2, 0), end: at(2, 2) },
      { kind: "completion", start: at(0, 0), end: at(0, 0) },
    ]);
    // A note with no answer draws no box.
    expect(drawn(state)).toEqual(["hover:a type@7-7", "pg-note-hl@8-10"]);
    state = state.update({ changes: { from: 0, insert: "zero\n" }, userEvent: "input" }).state;
    expect(drawn(state)).toEqual(["hover:a type@12-12", "pg-note-hl@13-15"]);
    // Text typed at an end of a highlight is not highlighted.
    state = made(
      state,
      [
        { from: 13, insert: "x" },
        { from: 15, insert: "y" },
      ],
      "input.type",
    );
    expect(drawn(state)).toEqual(["hover:a type@12-12", "pg-note-hl@14-16"]);
  });

  it("places the notes after the hidden prefix, and the files above the code", () => {
    const state = start(
      "setup\ncode",
      [{ kind: "hover", start: at(0, 0), end: at(0, 0), text: "t" }],
      6,
      [{ name: "lib.toy", text: "lib" }],
    );
    expect(drawn(state)).toEqual(["file:lib.toy@6-6", "hover:t@10-10"]);
  });

  it("puts an author's note at the end of its line, on a fixed part too, and drops it with the text (D206)", () => {
    const said = (
      n: number,
      line: number,
      end: number,
      part?: "prelude" | "after",
    ): PlacedNote => ({
      kind: "note",
      start: at(line, 0),
      end: at(line, end),
      text: `n${n}`,
      n,
      part,
    });
    const doc = "setup\ngiven\nb\none\ntwo\nafter";
    const part = (text: string) => ({ text, tokens: [] });
    const side: NotesSide = {
      notes: () => [said(2, 0, 3), said(1, 0, 5, "prelude"), said(3, 0, 5, "after")],
      files: () => [],
      mounted: () => () => {},
      fixed: () => ({ prelude: part("given\nb"), after: part("after") }),
      buttons: () => ({}) as NoteButtons,
    };
    const of = (from: number) => notesPart(side)(context(from));
    let state = EditorState.create({ doc, extensions: of(14) });
    expect(drawn(state)).toEqual(["note:n1@11-11", "note:n2@17-17", "note:n3@27-27"]);
    // Text at the end of the line goes before the number; one whose text went goes with it.
    state = made(state, { from: 17, insert: "!" }, "input.type");
    expect(drawn(state)).toEqual(["note:n1@11-11", "note:n2@18-18", "note:n3@28-28"]);
    state = made(state, { from: 14, to: 18 }, "delete");
    expect(drawn(state)).toEqual(["note:n1@11-11", "note:n3@24-24"]);
    // A document that does not hold the parts where the side has them draws none on them.
    expect(drawn(EditorState.create({ doc: "one", extensions: of(0) }))).toEqual(["note:n2@3-3"]);
  });

  it("makes every change whole, whoever made it, and shows the hidden spans it touches: no other", () => {
    const one = "a\nhidden\nb";
    const fn = "fn a(){}\nlet x = 1\nb()";
    const two = "a\nh1\nb\nh2\nc";
    const names = "let x = 1\nlet y = x\nx";
    type Change = { from: number; to?: number; insert?: string };
    /** What is changed: the document, its hidden lines, the changes; then the text and the spans still hidden. */
    const cases: [string, string, number[], Change[], string, string[], number?][] = [
      // The lines around a span are the reader's: an insertion at the end of the one before it or
      // at the start of the one after it, a change that ends before its line break.
      ["the line before", one, [1], [{ from: 1, insert: "x" }], "ax\nhidden\nb", ["hidden@3-9"]],
      ["the line after", one, [1], [{ from: 9, insert: "y" }], "a\nhidden\nyb", ["hidden@2-8"]],
      [
        "lines added before",
        one,
        [1],
        [{ from: 0, to: 1, insert: "A\nA" }],
        "A\nA\nhidden\nb",
        ["hidden@4-10"],
      ],
      [
        "a rename around the span",
        names,
        [1],
        [
          { from: 4, to: 5, insert: "z" },
          { from: 20, to: 21, insert: "z" },
        ],
        "let z = 1\nlet y = x\nz",
        ["hidden@10-19"],
      ],
      // Into the span, at its edges and over its line breaks.
      ["into the span", one, [1], [{ from: 3, to: 4, insert: "x" }], "a\nhxdden\nb", []],
      ["at its start", one, [1], [{ from: 2, insert: "x" }], "a\nxhidden\nb", []],
      ["at its end", one, [1], [{ from: 8, insert: "x" }], "a\nhiddenx\nb", []],
      ["the break before it", one, [1], [{ from: 1, to: 2 }], "ahidden\nb", []],
      ["the break after it", one, [1], [{ from: 8, to: 9 }], "a\nhiddenb", []],
      ["one break and the span", one, [1], [{ from: 1, to: 8 }], "a\nb", []],
      ["the span and both breaks", one, [1], [{ from: 1, to: 9 }], "ab", []],
      ["select all, then type", one, [1], [{ from: 0, to: 10, insert: "z" }], "z", []],
      ["a span that ends the code", "a\nhidden", [1], [{ from: 0, to: 8, insert: "q" }], "q", []],
      [
        "from the line before to its end",
        fn,
        [1],
        [{ from: 3, to: 18, insert: "Z" }],
        "fn Z\nb()",
        [],
      ],
      // A server's edits, as a formatter or a rename sends them: across an edge of the span, over
      // the whole code, one of several inside the span.
      [
        "across its start",
        fn,
        [1],
        [{ from: 6, to: 12, insert: "{ }\nlet" }],
        "fn a(){ }\nlet x = 1\nb()",
        [],
      ],
      [
        "across its end",
        fn,
        [1],
        [{ from: 17, to: 22, insert: "1;\nb();" }],
        "fn a(){}\nlet x = 1;\nb();",
        [],
      ],
      [
        "two edits that meet in the span",
        fn,
        [1],
        [
          { from: 0, to: 12, insert: "fn a() {}\nlet" },
          { from: 12, to: 22, insert: " x = 1;\nb();" },
        ],
        "fn a() {}\nlet x = 1;\nb();",
        [],
      ],
      [
        "the whole code, after a prefix",
        "pre\nh x\na\nb",
        [0],
        [{ from: 4, to: 11, insert: "h  x\nA\nB" }],
        "pre\nh  x\nA\nB",
        [],
        4,
      ],
      [
        "at the start of a span that starts the code",
        "pre\nhid\nb",
        [0],
        [{ from: 4, insert: "Z" }],
        "pre\nZhid\nb",
        [],
        4,
      ],
      [
        "a rename with an edit in the span",
        names,
        [1],
        [
          { from: 4, to: 5, insert: "z" },
          { from: 18, to: 19, insert: "z" },
          { from: 20, to: 21, insert: "z" },
        ],
        "let z = 1\nlet y = z\nz",
        [],
      ],
      // Two spans: each is shown by the change that touches it.
      [
        "one span covered, the other entered",
        two,
        [1, 3],
        [{ from: 0, to: 8, insert: "A\nh1\nB\nh" }],
        "A\nh1\nB\nh2\nc",
        [],
      ],
      [
        "one span of two",
        two,
        [1, 3],
        [{ from: 2, to: 3, insert: "H" }],
        "a\nH1\nb\nh2\nc",
        ["hidden@7-9"],
      ],
    ];
    // The reader's typing and deleting, a format, a rename, a server's `workspace/applyEdit`
    // (typed input), a site's edit and a remote one: the same change, the same outcome.
    for (const by of [
      "input.type",
      "delete.backward",
      "input.format",
      "input.rename",
      "site",
      "remote",
    ])
      for (const [name, doc, lines, changes, text, spans, codeStart = 0] of cases) {
        const code = doc.slice(codeStart).split("\n");
        const state = start(
          doc,
          lines.map((line) => ({
            kind: "hidden",
            start: at(line, 0),
            end: at(line, code[line]?.length ?? 0),
          })),
          codeStart,
        );
        expect(hiddenIn(state), name).toHaveLength(lines.length);
        const after = made(state, changes, by);
        expect
          .soft([after.doc.toString(), ...hiddenIn(after)], `${name}, ${by}`)
          .toEqual([text, ...spans]);
      }
  });

  it("never splits a change: the text is the change's own, and exactly the spans no change touches stay hidden", async () => {
    const inserted = fc.string({ unit: fc.constantFrom("a", "b", "\n"), maxLength: 4 });
    await fc.assert(
      fc.property(
        fc.array(fc.string({ unit: fc.constantFrom("a", "b"), maxLength: 3 }), {
          minLength: 1,
          maxLength: 8,
        }),
        fc.array(fc.tuple(fc.nat(7), fc.nat(2)), { maxLength: 3 }),
        fc.array(fc.tuple(fc.nat(40), fc.nat(6), inserted), { maxLength: 4 }),
        fc.constantFrom("", "pre\n"),
        fc.constantFrom("input.type", "input.format", "site"),
        (lines, hide, edits, prefix, by) => {
          const code = lines.join("\n");
          const codeStart = prefix.length;
          // Where each line starts in the document.
          const starts = lines.map(
            (_, i) => codeStart + lines.slice(0, i).reduce((n, line) => n + line.length + 1, 0),
          );
          // Hidden spans over random lines, which may overlap or touch; one of no text hides nothing.
          const spans = hide
            .filter(([first]) => first < lines.length)
            .map(([first, more]) => [first, Math.min(lines.length - 1, first + more)] as const)
            .map(([first, last]) => ({
              first,
              last,
              from: starts[first] as number,
              to: (starts[last] as number) + (lines[last] as string).length,
            }));
          const state = start(
            prefix + code,
            spans.map((s) => ({
              kind: "hidden",
              start: at(s.first, 0),
              end: at(s.last, (lines[s.last] as string).length),
            })),
            codeStart,
          );
          // Changes of the code, in order, none overlapping another.
          const changes: { from: number; to: number; insert: string }[] = [];
          let end = 0;
          for (const [at0, length, insert] of [...edits].sort((a, b) => a[0] - b[0])) {
            const from = Math.min(code.length, at0);
            const to = Math.min(code.length, from + length);
            if (from < end || (to === from && insert === "")) continue;
            changes.push({ from: codeStart + from, to: codeStart + to, insert });
            end = to;
          }
          const tr = state.update({ changes, ...(by === "site" ? {} : { userEvent: by }) });
          // Nothing duplicated, nothing lost: the text is the changes applied to the text before.
          expect(tr.state.doc.toString()).toBe(applyTextChanges(prefix + code, changes));
          const hiddenNow = hiddenIn(tr.state);
          // No span still hidden lies in or beside a changed range: its lines and the line breaks
          // around them are as they were.
          for (const span of hiddenNow) {
            const [from, to] = span.slice("hidden@".length).split("-").map(Number) as [
              number,
              number,
            ];
            tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
              expect(toB < from || fromB > to, `${span} and ${fromB}-${toB}`).toBe(true);
            });
          }
          // Exactly the spans no change touches stay hidden, moved by the changes before them.
          const kept = spans
            .filter((s) => s.to > s.from && !changes.some((c) => c.from <= s.to && c.to >= s.from))
            .map((s) => {
              const shift = changes
                .filter((c) => c.to < s.from)
                .reduce((n, c) => n + c.insert.length - (c.to - c.from), 0);
              return { from: s.from + shift, to: s.to + shift };
            })
            .sort((a, b) => a.from - b.from);
          const merged: { from: number; to: number }[] = [];
          for (const s of kept) {
            const last = merged.at(-1);
            if (last && s.from <= last.to + 1) last.to = Math.max(last.to, s.to);
            else merged.push({ ...s });
          }
          expect(hiddenNow).toEqual(merged.map((s) => `hidden@${s.from}-${s.to}`));
        },
      ),
      { numRuns: 500 },
    );
  });

  it("keeps a span hidden through a change of the prefix, and takes the feature's notes again when the code's start moves", () => {
    const notes: PlacedNote[] = [{ kind: "hidden", start: at(0, 0), end: at(0, 3) }];
    const side: NotesSide = {
      notes: () => notes,
      files: () => [],
      mounted: () => () => {},
      fixed: () => ({}),
      buttons: () => undefined,
    };
    // As the editor's own: the code's start is a field, changed with the prefix.
    const moves = StateEffect.define<number>();
    const start = StateField.define<number>({
      create: () => 4,
      update: (from, tr) => tr.effects.find((e) => e.is(moves))?.value ?? from,
    });
    const part = notesPart(side)({
      ...context(0),
      readersCode: (state) => {
        const from = state.field(start);
        return { from, to: state.doc.length, numberedFrom: from };
      },
    });
    let state = EditorState.create({ doc: "pre\nhid\nb", extensions: [start, part] });
    const prefix = (to: number, insert: string) => {
      state = state.update({
        changes: { from: 0, to, insert },
        effects: moves.of(insert.length),
      }).state;
      return [state.doc.toString(), ...hiddenIn(state)];
    };
    // Written again it ends where the span starts: a change that starts before the code is not the code's.
    expect(prefix(4, "prefix\n")).toEqual(["prefix\nhid\nb", "hidden@7-10"]);
    expect(prefix(7, "")).toEqual(["hid\nb", "hidden@0-3"]);
    // A prefix where there was none is an insertion at the span's own start, as the reader's typing there is.
    expect(prefix(0, "pre\n")).toEqual(["pre\nhid\nb", "hidden@4-7"]);
  });

  it("hides overlapping or touching spans once, and counts each hidden line once", () => {
    // Code lines 1 to 6; 2 to 3 and 3 to 4 overlap, 5 follows them: lines 2 to 5 are one span.
    const state = start("one\ntwo\nthr\nfou\nfiv\nsix", [
      { kind: "hidden", start: at(1, 0), end: at(2, 3) },
      { kind: "hidden", start: at(2, 0), end: at(3, 3) },
      { kind: "hidden", start: at(4, 0), end: at(4, 3) },
    ]);
    expect(drawn(state)).toEqual(["hidden@4-19"]);
    expect(numbers(state)).toEqual(["6:2"]);
  });

  it("hides nothing for a span that starts or ends inside a line", () => {
    const state = start("abc\ndef", [
      { kind: "hidden", start: at(0, 1), end: at(0, 3) },
      { kind: "hidden", start: at(1, 0), end: at(1, 1) },
    ]);
    expect(drawn(state)).toEqual([]);
  });

  it("numbers the lines after a hidden span over the lines shown, the prefix left out", () => {
    // A prefix line, then code lines 1 and 2 shown, 3 and 4 hidden, 5 and 6 shown.
    const doc = "prefix\none\ntwo\nh1\nh2\nfive\nsix";
    const from = doc.indexOf("h1");
    const state = start(doc, [{ kind: "hidden", start: at(2, 0), end: at(3, 2) }], 7);
    expect(drawn(state)).toEqual([`hidden@${from}-${from + 5}`]);
    expect(numbers(state)).toEqual(["6:3", "7:4"]);
  });
});
