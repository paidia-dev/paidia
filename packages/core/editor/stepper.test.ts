/**
 * The stepper (docs/plan.md D95): the checked code and the checking spans in the editor's state,
 * and the lines part on `plain` and `none`. Over `@codemirror/state` with
 * no view and a stand-in of the feature's host; the browser spec (`tests/steps.spec.ts`) draws them.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EditorState } from "@codemirror/state";
import { type DecorationSet, EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CodeRange } from "../../data/snapshot.ts";
import type { CodeLines, FeatureHost } from "../model/feature.ts";
import {
  checkedField,
  checkingField,
  codeStart,
  setChecked,
  setChecking,
  stepperPart,
} from "./stepper.ts";
import { stepperLines } from "./stepper-lines.ts";

beforeEach(() => {
  // No DOM here: a sheet is a stand-in.
  vi.stubGlobal(
    "CSSStyleSheet",
    class {
      replaceSync() {}
    },
  );
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A range of the reader's code from 0 to `to`, `to` on `line` at `character`. */
const upTo = (to: number, line: number, character: number): CodeRange => ({
  from: 0,
  to,
  start: { line: 0, character: 0 },
  end: { line, character },
});

/** A stand-in of the feature's host: a snapshot with the steps' keys. */
function fakeHost() {
  let snapshot: { checked?: CodeRange | undefined; checking: CodeRange[] } = { checking: [] };
  const listeners = new Set<() => void>();
  const disposers: (() => void)[] = [];
  const host = {
    model: {
      select: <T>(pick: (s: typeof snapshot) => T) => ({
        get: () => pick(snapshot),
        subscribe: (listener: () => void) => {
          let seen = pick(snapshot);
          const heard = () => {
            const now = pick(snapshot);
            if (Object.is(now, seen)) return;
            seen = now;
            listener();
          };
          listeners.add(heard);
          return () => listeners.delete(heard);
        },
      }),
    },
    onDispose: (run: () => void) => disposers.push(run),
  } as unknown as FeatureHost;
  return {
    host,
    set(next: Partial<typeof snapshot>) {
      snapshot = { ...snapshot, ...next };
      for (const listener of [...listeners]) listener();
    },
    dispose: () => {
      for (const run of disposers) run();
    },
  };
}

/** The decorations the state draws, as `class@from-to`. */
const drawn = (state: EditorState): string[] => {
  const out: string[] = [];
  for (const source of state.facet(EditorView.decorations)) {
    const set = (typeof source === "function" ? null : source) as DecorationSet | null;
    for (const iter = set?.iter(); iter?.value; iter.next()) {
      out.push(`${(iter.value.spec as { class?: string }).class}@${iter.from}-${iter.to}`);
    }
  }
  return out;
};

describe("the stepper in the editor", () => {
  const api = { step: vi.fn(), leave: vi.fn(), inspect: vi.fn(), viewRange: vi.fn() };
  const create = (doc: string, start: number) =>
    EditorState.create({
      doc,
      extensions: stepperPart(
        fakeHost().host,
        api,
      )({ codeStart: start, disabled: new Set(), rung: "basic" }),
    });

  it("draws the checked code from the code's start, moves it with an edit, and takes it away", () => {
    // Four characters of setup before the reader's code.
    let state = create("set\nintro n.\nsimpl.\n", 4);
    expect(state.facet(codeStart)).toBe(4);
    state = state.update({ effects: setChecked.of(12) }).state;
    expect(drawn(state)).toEqual(["pg-checked@4-12"]);
    // Text typed before the end moves it; text typed after it does not.
    state = state.update({ changes: { from: 5, insert: "xx" } }).state;
    expect(drawn(state)).toEqual(["pg-checked@4-14"]);
    state = state.update({ changes: { from: 20, insert: "y" } }).state;
    expect(state.field(checkedField).end).toBe(14);
    // Text typed at the end is not checked.
    state = state.update({ changes: { from: 14, insert: "z" } }).state;
    expect(drawn(state)).toEqual(["pg-checked@4-14"]);
    state = state.update({ effects: setChecked.of(null) }).state;
    expect(drawn(state)).toEqual([]);
  });

  it("keeps the spans being checked where the reader's edits move them", () => {
    let state = create("a.\nb.\nc.\n", 0);
    state = state.update({ effects: setChecking.of([{ from: 3, to: 5 }]) }).state;
    state = state.update({ changes: { from: 0, insert: "zz\n" } }).state;
    expect(state.field(checkingField)).toEqual([{ from: 6, to: 8 }]);
    state = state.update({ effects: setChecking.of([]) }).state;
    expect(state.field(checkingField)).toEqual([]);
  });

  it("draws the bars in a gutter of no width, solid and dashed, an outline in forced colours, and one tint", () => {
    const css = readFileSync(join(import.meta.dirname, "stepper.css"), "utf8").replace(/\s+/g, " ");
    expect(css).toContain(".cm-editor .pg-checking-gutter { width: 0; min-width: 0;");
    expect(css).toMatch(/\.pg-checking-bar \{[^}]*repeating-linear-gradient/);
    expect(css).toMatch(/\.cm-editor \.pg-checked-bar \{ background: var\(--pg-green/);
    expect(css).toMatch(/\.pg-checked-line \{ box-shadow: inset 3px 0/);
    const forced = css.slice(css.indexOf("forced-colors: active"));
    expect(forced).toMatch(/\.pg-checked \{ background: transparent; outline: 1px dotted/);
    expect(forced).toMatch(/\.cm-editor \.pg-checked-bar \{ background: CanvasText/);
    // The tint is the token's, not a copy of its default (D83).
    expect(css).toContain("background: var(--pg-checked, var(--pgd-checked));");
    // Never two tints under the text: the current line's gives way.
    expect(css).toContain(
      ".cm-editor .cm-activeLine:has(.pg-checked) { background: transparent; }",
    );
  });
});

describe("the lines part", () => {
  /** Lines that stand in for the field's: each a set of classes. */
  const fakeLines = (n: number) => {
    const made = () =>
      Array.from({ length: n }, () => {
        const classes = new Set<string>();
        const toggle = (name: string, on: boolean) => {
          if (on) classes.add(name);
          else classes.delete(name);
        };
        return { classes, classList: { toggle } };
      });
    let elements = made();
    let redraw = () => {};
    const lines = {
      elements: () => elements,
      hide: () => () => {},
      number: (line: number) => line + 1,
      onChange: (listener: () => void) => {
        redraw = listener;
        return () => {
          redraw = () => {};
        };
      },
    } as unknown as CodeLines;
    return {
      lines,
      marked: () => elements.flatMap((e, i) => (e.classes.has("pg-checked") ? [i] : [])),
      redraw: () => {
        elements = made();
        redraw();
      },
    };
  };

  it("marks each line that holds checked code, again when the lines are drawn again, and none once it goes", () => {
    const fake = fakeHost();
    const field = fakeLines(4);
    const off = stepperLines(fake.host)(field.lines, {
      rung: "plain",
      disabled: new Set(),
    });
    expect(field.marked()).toEqual([]);
    fake.set({ checked: upTo(12, 1, 3) });
    expect(field.marked()).toEqual([0, 1]);
    // Checked code that ends at a line's start holds none of that line.
    fake.set({ checked: upTo(9, 1, 0) });
    expect(field.marked()).toEqual([0]);
    field.redraw();
    expect(field.marked()).toEqual([0]);
    fake.set({ checked: upTo(20, 3, 1) });
    expect(field.marked()).toEqual([0, 1, 2, 3]);
    off();
    expect(field.marked()).toEqual([]);
  });
});
