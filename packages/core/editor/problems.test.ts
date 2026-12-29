// The problems the editor keeps (docs/plan.md D169); the keys and what is drawn are the browser
// tests' (tests/access.spec.ts, tests/links.spec.ts).
import { EditorState, StateEffect } from "@codemirror/state";
import { type DecorationSet, EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { codeReader } from "./code.ts";
import { stillChosen } from "./problem-list.ts";
import {
  giveProblems,
  type OtherPlaces,
  problemOf,
  problemsAtCursor,
  problemsExtension,
  problemsOf,
  SERVER,
} from "./problems.ts";

const at = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
const problem = (message: string, from: number, to: number, more: object = {}) =>
  problemOf({ range: at, message, ...more }, from, to, () => false);
const said = (state: EditorState) =>
  problemsOf(state).map(({ message, from, to }) => [message, from, to]);

describe("the editor's problems", () => {
  const extensions = problemsExtension(() => "", true);
  const empty = EditorState.create({ doc: "one two three", extensions });
  const given = empty.update({
    effects: [
      giveProblems.of({ by: "run", problems: [problem("both", 4, 7), problem("run", 0, 3)] }),
      giveProblems.of({ by: SERVER, problems: [problem("both", 4, 7), problem("server", 8, 13)] }),
    ],
  }).state;

  it("are those of the server and of the runs, once each, in the code's order", () => {
    expect(said(given)).toEqual([
      ["run", 0, 3],
      ["both", 4, 7],
      ["server", 8, 13],
    ]);
    // One before the first numbered line is not the reader's.
    const later = codeReader.of(({ doc }) => ({ from: 8, to: doc.length, numberedFrom: 4 }));
    const beside = given.update({ effects: StateEffect.appendConfig.of(later) }).state;
    expect(said(beside).map(([message]) => message)).toEqual(["both", "server"]);
    const cleared = given.update({ effects: giveProblems.of({ by: SERVER, problems: [] }) }).state;
    expect(said(cleared).map(([message]) => message)).toEqual(["run", "both"]);
    // The same words with other line breaks are the same problem.
    const broken = giveProblems.of({ by: "run", problems: [problem("both\n", 4, 7)] });
    expect(said(given.update({ effects: broken }).state)).toHaveLength(2);
  });

  it("move with an edit, and go with the code they are about", () => {
    expect(said(given.update({ changes: { from: 1, to: 2, insert: "NN" } }).state)).toEqual([
      ["run", 0, 4],
      ["both", 5, 8],
      ["server", 9, 14],
    ]);
    expect(said(given.update({ changes: { from: 3, to: 8 } }).state)).toEqual([
      ["run", 0, 3],
      ["server", 3, 8],
    ]);
  });

  it("are drawn where they are after an edit, a place with no text too, until its surroundings go", () => {
    const points = empty.update({
      effects: giveProblems.of({ by: "run", problems: [problem("a", 3, 3), problem("b", 4, 7)] }),
    }).state;
    const drawn = (state: EditorState) => {
      const places: number[][] = [];
      for (const set of state.facet(EditorView.decorations))
        (set as DecorationSet).between(0, state.doc.length, (from, to) => {
          places.push([from, to]);
        });
      return places;
    };
    for (const [change, left] of [
      [
        { from: 0, insert: "NN" },
        [
          [5, 5],
          [6, 9],
        ],
      ],
      [
        { from: 3, insert: "NN" },
        [
          [5, 5],
          [6, 9],
        ],
      ],
      [{ from: 2, to: 4 }, [[2, 5]]],
      [{ from: 4, to: 8 }, [[3, 3]]],
    ] as const) {
      const { state } = points.update({ changes: change });
      expect(said(state).map(([, from, to]) => [from, to])).toEqual(left);
      expect(drawn(state)).toEqual(left);
    }
  });

  it("say more where one of two that are the same has a code, or a page that describes it", () => {
    const described = { code: "E1", codeDescription: { href: "https://docs.test/E1" } };
    const [bare, code, page] = [{}, { code: "E1" }, described].map((m) => problem("p", 0, 3, m));
    for (const [first, second, kept] of [
      [page, code, page],
      [code, page, page],
      [bare, code, code],
      [code, bare, code],
    ]) {
      const { state } = empty.update({
        effects: [
          giveProblems.of({ by: SERVER, problems: first ? [first] : [] }),
          giveProblems.of({ by: "run", problems: second ? [second] : [] }),
        ],
      });
      expect(problemsOf(state)).toEqual([kept]);
    }
    // What only the other of the two says stays: how many other places it names is heard with the code (D267).
    const others = { count: 2 } as OtherPlaces;
    const { state } = empty.update({
      effects: [
        giveProblems.of({ by: SERVER, problems: [{ ...problem("p", 0, 3), others }] }),
        giveProblems.of({ by: "run", problems: page ? [page] : [] }),
      ],
    });
    expect(problemsOf(state)).toEqual([{ ...page, others }]);
    expect(problemsAtCursor(state)).toBe("Error: p (E1; other places: 2)");
    // A message that names its severity is heard as it stands.
    const warning = problem("Warning 8: not every case", 0, 3, { severity: 2 });
    const named = empty.update({ effects: giveProblems.of({ by: SERVER, problems: [warning] }) });
    expect(problemsAtCursor(named.state)).toBe("Warning 8: not every case");
  });

  it("draw what their tags say, a hint by it alone, whoever of two that are the same says it", () => {
    const classes = (...given: ReturnType<typeof problem>[][]) => {
      const { state } = empty.update({
        effects: given.map((problems, i) => giveProblems.of({ by: `${i}`, problems })),
      });
      const found: string[] = [];
      for (const set of state.facet(EditorView.decorations))
        (set as DecorationSet).between(0, state.doc.length, (_from, _to, { spec }) => {
          found.push(spec.class);
        });
      return found.sort();
    };
    const line = (name: string) => `cm-lintRange cm-lintRange-${name}`;
    expect(classes([problem("p", 0, 3, { severity: 4, tags: [1, 9] })])).toEqual([
      "pg-unnecessary",
    ]);
    expect(classes([problem("p", 0, 3, { severity: 4, tags: [9] })])).toEqual([line("hint")]);
    expect(
      classes([problem("p", 0, 3, { code: "E1" })], [problem("p", 0, 3, { tags: [2] })]),
    ).toEqual([line("error"), "pg-deprecated"]);
  });

  it("have at most 100 marks over each other, and are all listed", () => {
    // Two at each place, each place within the one before, then one behind them all.
    const many = Array.from({ length: 2000 }, (_, i) => problem(`p${i}`, i >> 1, 1000));
    const { state } = EditorState.create({ doc: "x".repeat(1010), extensions }).update({
      effects: giveProblems.of({ by: SERVER, problems: [...many, problem("last", 1000, 1010)] }),
    });
    const over = Array<number>(1010).fill(0);
    for (const set of state.facet(EditorView.decorations))
      (set as DecorationSet).between(0, state.doc.length, (from, to) => {
        for (let place = from; place < to; place++) over[place] = (over[place] ?? 0) + 1;
      });
    expect([Math.max(...over), over[999], over[1000]]).toEqual([100, 100, 1]);
    expect(problemsOf(state)).toHaveLength(2001);
  });

  it("keep the one chosen in the list: the same words, nearest to where it was", () => {
    const list = [problem("a", 0, 3), problem("b", 4, 7), problem("a", 8, 13)];
    const chosen = (message: string, from: number) =>
      stillChosen(list, problem(message, from, from + 1), from);
    expect(chosen("a", 1)).toBe(0);
    expect(chosen("a", 9)).toBe(2);
    // Gone: the next one after its place, else the last.
    expect(chosen("c", 2)).toBe(1);
    expect(chosen("c", 20)).toBe(2);
    expect(stillChosen([], undefined, 0)).toBe(0);
    // Another place that a problem names is chosen again by its words, and never in place of a problem that went.
    const [first, last] = [problem("a", 0, 3), problem("b", 9, 12)];
    const place = { ...first, from: 7, to: 8, place: { words: "3:1 here", go: () => {} } };
    expect(stillChosen([first, place, last], place, 7)).toBe(1);
    expect(stillChosen([first, place, last], problem("c", 5, 6), 5)).toBe(2);
    // Two problems name the same place: the one of the two that was chosen.
    expect([1, 3].map((i) => stillChosen([first, place, last, place], place, 7, i))).toEqual([
      1, 3,
    ]);
  });
});
