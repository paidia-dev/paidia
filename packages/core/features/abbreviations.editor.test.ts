/**
 * Symbols typed by name (docs/plan.md D260) on CodeMirror's state alone: when a name is open, when its
 * symbol takes its place, and what the list and the hover have. The keys, the input methods' wait and the
 * look are a browser's (`tests/abbreviations.spec.ts`).
 */
import { history, undo } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import python from "@shikijs/langs/python";
import { describe, expect, it } from "vitest";
import { textmate } from "../editor.ts";
import { translate } from "../highlight-translate.ts";
import { type Grammar, Highlighter } from "../highlight.ts";
import type { AbbreviationsFile } from "../../protocol/index.ts";
import { abbreviations } from "./abbreviations.editor.ts";

const TABLE = {
  to: "→",
  top: "⊤",
  r: "→",
  alpha: "α",
  "<>": "⟨$0⟩",
  "<": "≤",
  "->": "->",
  ".": ".",
};

/** The code `before`, the cursor at its end, and `text` typed there key by key; `|` is the cursor. */
function editor(before = "", leader = "\\", table: AbbreviationsFile = TABLE) {
  const { typing, settled, list, symbolAt } = abbreviations(table, leader);
  let state = EditorState.create({
    doc: before,
    selection: { anchor: before.length },
    extensions: [
      history(),
      typing,
      textmate(new Highlighter(python as unknown as Grammar[], { translate }), "python"),
    ],
  });
  /** What the view does right after a change, unless an input method composes. */
  const settle = () => {
    const spec = settled(state);
    if (spec) state = state.update(spec).state;
  };
  const e = {
    type: (text: string, composes = false) => {
      for (const char of text) {
        state = state.update(state.replaceSelection(char), { userEvent: "input.type" }).state;
        if (!composes) settle();
      }
      return e;
    },
    settle: () => {
      settle();
      return e;
    },
    delete: () => {
      const { head } = state.selection.main;
      const changes = { from: head - 1, to: head };
      state = state.update({ changes, userEvent: "delete.backward" }).state;
      return e;
    },
    move: (anchor: number) => {
      state = state.update({ selection: { anchor } }).state;
      return e;
    },
    undo: () => {
      undo({ state, dispatch: (tr) => (state = tr.state) });
      return e;
    },
    code: () => {
      const { head } = state.selection.main;
      return `${state.sliceDoc(0, head)}|${state.sliceDoc(head)}`;
    },
    /** The symbols that the list has at the cursor, with their names. */
    list: (asked = false) =>
      list(state, state.selection.main.head, asked)?.options.map((o) => `${o.label} ${o.detail}`),
    symbolAt: (at: number) => symbolAt(state, at),
  };
  return e;
}

describe("a symbol typed by its name (D260)", () => {
  it("takes the name's place at once if no longer name begins with it, else with the next character that ends it", () => {
    expect(editor().type("\\alpha").code()).toBe("α|");
    expect(editor().type("\\to").code()).toBe("\\to|");
    expect(editor("(x ").type("\\to y").code()).toBe("(x → y|");
    expect(editor().type("\\to\\top").code()).toBe("→⊤|");
    // Another leader, such as BQN's.
    expect(editor("", "`").type("`to`r").code()).toBe("→→|");
  });

  it("takes the space for a name where the table has it, and shows it with a sign", () => {
    const e = editor("", "\\", { " ": "‿", r: "↑" });
    expect(e.type("1\\ 2 \\").code()).toBe("1‿2 \\|");
    expect(e.list()).toEqual(["‿ \\␣", "↑ \\r"]);
    expect(e.symbolAt(1)?.text).toBe("‿ \\␣");
    // A line that ends with the leader goes on in the next one.
    expect(e.type("\n").code()).toBe("1‿2 \\\n|");
  });

  it("says what a symbol is called, and finds it by a word of that where the reader asks", () => {
    const table = {
      r: { symbol: "↑", title: "Take, Prefixes" },
      c: { symbol: "↓", title: "Drop, Suffixes" },
      "[": "←",
    };
    expect(editor("", "\\", table).type("\\").list()).toEqual([
      "↑ \\r Take, Prefixes",
      "↓ \\c Drop, Suffixes",
      "← \\[",
    ]);
    expect(editor("2 Pre", "\\", table).list(true)).toEqual(["↑ \\r Take, Prefixes"]);
    for (const before of ["2 Pre", "p", "ake"])
      expect(editor(before, "\\", table).list(before !== "2 Pre")).toBeUndefined();
  });

  it("puts the cursor where the symbol says, and what is typed on goes there", () => {
    expect(editor("f ").type("\\<>x").code()).toBe("f ⟨x|⟩");
    expect(editor().type("\\<x").code()).toBe("≤x|");
  });

  it("leaves a name that is not whole, one that the reader moved away from, and what they did not type", () => {
    expect(editor().type("\\al x").code()).toBe("\\al x|");
    expect(editor().type("\\to").move(0).type(" ").move(4).type(" ").code()).toBe(" \\to |");
    expect(editor("\\t").type("op ").code()).toBe("\\top |");
    expect(editor().type("\\tx").delete().type("op").code()).toBe("\\top|");
    // A letter less, and the name goes on.
    expect(editor().type("\\alp").delete().type("pha").code()).toBe("α|");
  });

  it("is one step to undo, which gives back the name as it was typed and is not done again", () => {
    const e = editor("x").type("\\to ");
    expect(e.undo().code()).toBe("x\\to |");
    expect(e.type("y").code()).toBe("x\\to y|");
  });

  it("leaves the leader in a string to the language, and is there in a comment", () => {
    expect(editor('s = "').type("\\r\\alpha").code()).toBe('s = "\\r\\alpha|');
    expect(editor("c = '").type("\\alpha").code()).toBe("c = '\\alpha|");
    expect(editor('f "a"').type("\\alpha").code()).toBe('f "a"α|');
    // A number is no string.
    expect(editor("f 1").type("\\to 2").code()).toBe("f 1→ 2|");
    expect(editor("x # ").type("\\alpha").code()).toBe("x # α|");
  });

  it("waits while an input method composes, and then leaves the cursor where the reader went on", () => {
    expect(editor().type("\\alpha", true).code()).toBe("\\alpha|");
    expect(editor().type("\\alpha", true).settle().code()).toBe("α|");
    expect(editor().type("\\<>x", true).settle().code()).toBe("⟨x|⟩");
    expect(editor("ab").type("\\alpha", true).move(1).settle().code()).toBe("a|bα");
  });

  it("lists the symbols with their names: all as the table has them, then the closest name first", () => {
    const e = editor();
    expect(e.list()).toBeUndefined();
    expect(e.type("\\").list()).toHaveLength(Object.keys(TABLE).length);
    expect(e.type("t").list()).toEqual(["→ \\to", "⊤ \\top"]);
    // In a string, and for a name that the reader came back to: when they ask.
    expect(editor('s = "\\al').list()).toBeUndefined();
    expect(editor('s = "\\al').list(true)).toEqual(["α \\alpha"]);
  });

  it("says how a symbol is typed, each part of a pair too, and nothing of what a keyboard has", () => {
    const e = editor("a → ⟨b⟩.");
    expect(e.symbolAt(2)).toEqual({ from: 2, to: 3, text: "→ \\to \\r" });
    expect(e.symbolAt(6)).toMatchObject({ from: 6, text: "⟩ \\<>" });
    expect([0, 3, 7, 8].map(e.symbolAt).filter(Boolean)).toEqual([]);
  });
});
