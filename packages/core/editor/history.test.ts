/**
 * The mark in CodeMirror's undo history (docs/plan.md D115), on states with no view. Whatever moves
 * the history's depth may make a step count as one from before the mark, never the other way round.
 */
import { history, invertedEffects, isolateHistory, redo, undo } from "@codemirror/commands";
import { EditorState, StateEffect, Transaction, type TransactionSpec } from "@codemirror/state";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { diffText } from "../changes.ts";
import { historyMark } from "./history.ts";

/** An effect the history keeps, as an extension of a site's may have. */
const noted = StateEffect.define<number>();

/** How a change comes: `compose` joins the one before it whatever the time, `isolated` none. */
const KINDS = ["new", "grouped", "compose", "isolated", "paste", "unnamed"] as const;
type Kind = (typeof KINDS)[number];

/** An editor's state and its mark; `crossed`: what the last transaction said. */
function rig(doc = "") {
  let state = EditorState.create({
    doc,
    extensions: [
      history(),
      invertedEffects.of((tr) =>
        tr.effects.flatMap((e) => (e.is(noted) ? [noted.of(-e.value)] : [])),
      ),
    ],
  });
  const mark = historyMark();
  let time = 1;
  const it = {
    crossed: false,
    text: () => state.doc.toString(),
    follow(tr: Transaction) {
      state = tr.state;
      it.crossed = mark.crossed(tr);
    },
    dispatch: (spec: TransactionSpec) => it.follow(state.update(spec)),
    /** The reader types `insert` at `at` (default: the end), an event of its own unless `kind` joins it. */
    type(insert: string, { at = state.doc.length, kind = "new" as Kind } = {}) {
      time += kind === "grouped" || kind === "compose" ? 0 : 10_000;
      const events = { compose: "input.type.compose", paste: "input.paste", unnamed: undefined };
      const userEvent = kind in events ? events[kind as keyof typeof events] : "input.type";
      it.dispatch({
        changes: { from: at, insert },
        ...(userEvent ? { userEvent } : {}),
        annotations: [
          Transaction.time.of(time),
          ...(kind === "isolated" ? [isolateHistory.of("full")] : []),
        ],
      });
    },
    select: (at: number) =>
      it.dispatch({
        selection: { anchor: Math.min(at, state.doc.length) },
        userEvent: "select",
        annotations: Transaction.time.of(time),
      }),
    /** A step of the history that changes no text. */
    note: () => it.dispatch({ effects: noted.of(1), annotations: Transaction.time.of(time) }),
    remove(from: number, to: number) {
      time += 10_000;
      it.dispatch({
        changes: { from, to },
        userEvent: "delete.selection",
        annotations: Transaction.time.of(time),
      });
    },
    /** The site's text, as `code =` writes it: outside the history. */
    code: (next: string) =>
      it.dispatch({
        changes: diffText(it.text(), next),
        annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
      }),
    /** The site's text, as `reset()` writes it: a step of the history. */
    reset(next: string) {
      time += 10_000;
      it.dispatch({
        changes: diffText(it.text(), next),
        annotations: Transaction.time.of(time),
      });
    },
    /** Whether there was a step, and whether it crossed the mark. */
    undo: () => (undo({ state, dispatch: it.follow }) ? it.crossed : undefined),
    redo: () => (redo({ state, dispatch: it.follow }) ? it.crossed : undefined),
    mark: () => mark.set(state),
  };
  return it;
}

describe("a mark in the undo history (D115)", () => {
  it("lets the reader undo and redo what they typed after it, and tells a step past it", () => {
    const e = rig("evil()");
    e.type(" more");
    e.reset("ok()");
    e.mark();
    e.type("1");
    e.type("2");
    expect([e.undo(), e.redo(), e.undo(), e.undo()]).toEqual([false, false, false, false]);
    expect(e.text()).toBe("ok()");
    expect(e.undo()).toBe(true);
    expect(e.text()).toBe("evil() more");
  });

  it("tells a redo of what was undone before it, until typing drops that", () => {
    const e = rig("evil()");
    e.type(" more");
    e.undo();
    e.code("ok()");
    e.mark();
    expect(e.redo()).toBe(true);
    expect(e.text()).toBe("ok() more");
    e.undo();
    e.mark();
    e.type("1");
    expect([e.undo(), e.redo()]).toEqual([false, false]);
  });

  it("counts typing grouped with an event from before it as from before it", () => {
    const e = rig("evil()");
    e.type("1");
    e.mark();
    e.type("2", { kind: "grouped" });
    expect(e.undo()).toBe(true);
    expect(e.text()).toBe("evil()");
  });

  it("errs toward `true` once a long history dropped its oldest events", () => {
    const e = rig();
    for (let i = 0; i < 5; i++) e.type("x");
    e.reset("ok()");
    e.mark();
    for (let i = 0; i < 150; i++) e.type("1");
    const said: unknown[] = [];
    for (let s = e.undo(); s !== undefined; s = e.undo()) said.push(s);
    // The six from before it are gone; the last six steps count as theirs all the same.
    expect(e.text()).toMatch(/^ok\(\)1+$/);
    expect(said.lastIndexOf(false)).toBe(said.length - 7);
    expect(said.indexOf(true)).toBe(said.length - 6);
  });

  it("errs toward `true` where a change from outside emptied events under the reader's own", () => {
    const e = rig("ok()");
    e.type("abc");
    e.type("def");
    e.mark();
    e.type("1", { at: 0 });
    // The site takes both texts from before the mark away: undoing the "1" drops their events too.
    e.code("1ok()");
    expect(e.undo()).toBe(true);
    expect(e.text()).toBe("ok()");
    expect(e.undo()).toBeUndefined();
  });

  it("covers all the history holds at a second mark, to undo and to redo", () => {
    const e = rig("evil()");
    e.remove(0, 4);
    e.reset("ok()");
    e.mark();
    expect(e.undo()).toBe(true);
    e.code("ok()");
    e.mark();
    expect(e.undo()).toBe(true);
    expect(e.text()).toContain("evil");
    e.code("ok()");
    e.mark();
    e.type("2");
    expect(e.undo()).toBe(false);
  });

  it("tells a step of another undo than CodeMirror's, also before any mark", () => {
    const e = rig("ok()");
    e.type("1");
    e.dispatch({ changes: { from: 0, insert: "evil()" }, userEvent: "undo" });
    expect(e.crossed).toBe(true);
    e.dispatch({ changes: { from: 0, insert: "evil()" }, userEvent: "redo" });
    expect(e.crossed).toBe(true);
  });

  it("starts anew with an editor made again: its history holds nothing from before", () => {
    const e = rig("ok()");
    e.type("1");
    expect([e.undo(), e.redo()]).toEqual([false, false]);
  });

  it("never lets a step bring text from before a mark back unsaid", async () => {
    // Before a mark only capitals are typed, after it only digits: a capital that a step brings
    // back is from before it.
    const at = fc.nat(12);
    const action = fc.oneof(
      {
        weight: 6,
        arbitrary: fc.record({ do: fc.constant("type"), at, kind: fc.constantFrom(...KINDS) }),
      },
      { weight: 3, arbitrary: fc.record({ do: fc.constant("remove"), at, to: at }) },
      { weight: 2, arbitrary: fc.record({ do: fc.constant("select"), at }) },
      { weight: 1, arbitrary: fc.record({ do: fc.constant("note") }) },
      { weight: 5, arbitrary: fc.record({ do: fc.constant("undo") }) },
      { weight: 3, arbitrary: fc.record({ do: fc.constant("redo") }) },
      { weight: 1, arbitrary: fc.record({ do: fc.constant("code"), at }) },
    );
    type Action = { do: string; at?: number; to?: number; kind?: Kind };
    const run = (e: ReturnType<typeof rig>, a: Action, typed: string) => {
      const length = e.text().length;
      const from = Math.min(a.at ?? 0, length);
      if (a.do === "type") e.type(typed, { at: from, ...(a.kind ? { kind: a.kind } : {}) });
      else if (a.do === "remove")
        e.remove(Math.min(from, a.to ?? 0), Math.max(from, Math.min(a.to ?? 0, length)));
      else if (a.do === "select") e.select(from);
      else if (a.do === "note") e.note();
      else if (a.do === "undo") return e.undo() === true;
      else if (a.do === "redo") return e.redo() === true;
      else e.code("ok()".slice(0, a.at));
      return false;
    };
    await fc.assert(
      fc.property(
        fc.array(
          fc.tuple(
            fc.array(action, { maxLength: 12 }),
            fc.boolean(),
            fc.array(action, { maxLength: 16 }),
          ),
          { minLength: 1, maxLength: 3 },
        ),
        (periods) => {
          const e = rig("EVIL");
          for (const [before, reset, after] of periods) {
            for (const a of before) run(e, a, "X");
            (reset ? e.reset : e.code)("ok()");
            e.mark();
            for (const a of after) {
              if (run(e, a, "1")) break;
              expect(e.text()).not.toMatch(/[A-Z]/);
            }
            // A stranger's text again, for the next mark.
            e.code("EVIL");
          }
        },
      ),
      { numRuns: 500 },
    );
  });
});
