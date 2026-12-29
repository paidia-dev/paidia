/**
 * The guard of the editor's prefix (docs/plan.md D49, D157), on a CodeMirror state with no view: a
 * change that reaches from the prefix into the code is made on the code alone only when it is the
 * reader's typing over a selection; any other is refused whole, never cut. And the manifest's `editor`:
 * every field has a reader, and what the reader types comes out as the language is written.
 */
import { closeBrackets, insertBracket } from "@codemirror/autocomplete";
import { insertNewlineAndIndent, toggleComment } from "@codemirror/commands";
import { ensureSyntaxTree, highlightingFor } from "@codemirror/language";
import { EditorState, type StateCommand, type Transaction } from "@codemirror/state";
import { highlightTree } from "@lezer/highlight";
import ocaml from "@shikijs/langs/ocaml";
import elixir from "@shikijs/langs/elixir";
import python from "@shikijs/langs/python";
import ruby from "@shikijs/langs/ruby";
import scheme from "@shikijs/langs/scheme";
import shell from "@shikijs/langs/shellscript";
import { describe, expect, it } from "vitest";
import { editorSyntax, type Manifest } from "../protocol/manifest.ts";
import { prefixGuard, textmate } from "./editor.ts";
import { codeReader } from "./editor/code.ts";
import { syntaxExtension } from "./editor/typing.ts";
import { translate } from "./highlight-translate.ts";
import { type Grammar, Highlighter } from "./highlight.ts";

// "pre\n" is the prefix; the code starts at 4.
const code = codeReader.of(({ doc }) => ({ from: 4, to: doc.length, numberedFrom: 4 }));
const start = () => EditorState.create({ doc: "pre\ncode", extensions: [code, prefixGuard()] });

describe("the prefix's guard", () => {
  it("makes the reader's typing over a selection into the prefix act on the code alone", () => {
    const state = start();
    const typed = state.update({
      changes: { from: 2, to: 6, insert: "X" },
      userEvent: "input.type",
    }).state;
    expect(typed.doc.toString()).toBe("pre\nXde");
    const deleted = state.update({ changes: { from: 0, to: 8 }, userEvent: "delete" }).state;
    expect(deleted.doc.toString()).toBe("pre\n");
  });

  it("refuses whole any other change that reaches into the prefix: a completion's, a drop, an extension's", () => {
    const state = start();
    for (const userEvent of ["input.complete", "move.drop", undefined]) {
      const next = state.update({
        changes: { from: 0, to: 8, insert: "pre\nformatted" },
        ...(userEvent ? { userEvent } : {}),
      }).state;
      expect(next.doc.toString()).toBe("pre\ncode");
    }
    // Within the prefix alone, nothing; within the code, all.
    expect(
      state.update({ changes: { from: 0, to: 1 }, userEvent: "delete" }).state.doc.toString(),
    ).toBe("pre\ncode");
    expect(state.update({ changes: { from: 4, to: 8, insert: "x" } }).state.doc.toString()).toBe(
      "pre\nx",
    );
  });
});

/** The code after `keys`, typed or pressed in a language whose `editor` is `syntax`; `|` is the cursor. */
function typed(
  syntax: Manifest["editor"],
  keys: readonly (string | StateCommand)[],
  [language, grammar]: readonly [string, unknown] = ["python", python],
): string {
  const grammars = grammar as Grammar[];
  let state = EditorState.create({
    extensions: [
      closeBrackets(),
      syntaxExtension(syntax),
      textmate(new Highlighter(grammars, { translate }), language),
    ],
  });
  const dispatch = (tr: Transaction) => {
    state = tr.state;
  };
  for (const key of keys)
    if (typeof key === "function") key({ state, dispatch });
    else
      for (const char of key)
        dispatch(
          insertBracket(state, char) ??
            state.update(state.replaceSelection(char), { userEvent: "input.type" }),
        );
  const { head } = state.selection.main;
  return `${state.sliceDoc(0, head)}|${state.sliceDoc(head)}`;
}
const enter = insertNewlineAndIndent;
const deleteNext: StateCommand = ({ state, dispatch }) => {
  const { head } = state.selection.main;
  dispatch(state.update({ changes: { from: head, to: head + 1 } }));
  return true;
};

describe("the manifest's editor (D9, D227)", () => {
  it("has a reader for every field", () => {
    const read: string[] = [];
    syntaxExtension(
      new Proxy({}, { get: (_, field) => void (typeof field === "string" && read.push(field)) }),
    );
    // The symbols are a feature's (D260); the line numbers and the wrapping the model joins with the page's word
    // (model/aids.ts, D259).
    expect([...read, "abbreviations", "lineNumbers", "wrap"].sort()).toEqual(
      Object.keys(editorSyntax.args[0] as object).sort(),
    );
  });

  it("comments a line and takes the mark away, by a block where the language has no other", () => {
    const marks = { line: "--", block: ["(*", "*)"] as [string, string] };
    expect(typed({ comments: marks }, ["let", toggleComment])).toBe("-- let|");
    expect(typed({ comments: marks }, ["let", toggleComment, toggleComment])).toBe("let|");
    const block = { comments: { block: marks.block } };
    expect(typed(block, ["let", toggleComment])).toBe("(* let| *)");
    expect(typed(block, ["let", toggleComment, toggleComment])).toBe("let|");
  });

  it("closes the brackets and the quotes that the language names, and no other", () => {
    for (const text of ["'a list", "(car 'x)", "&'a str"])
      expect(typed({}, [text]).replace("|", "")).toBe(text);
    expect(typed({}, ['f("'])).toBe('f("|")');
    expect(typed({ quotes: ['"', "'"] }, ["f('"])).toBe("f('|')");
    expect(typed({ quotes: [], brackets: [["⟨", "⟩"]] }, ['⟨("'])).toBe('⟨("|⟩');
  });

  it("ends a string with the quote that is typed, and adds no second one", () => {
    // The closing quote that the editor wrote is deleted, as in a text pasted without it.
    expect(typed({}, ['print("', deleteNext, "Hello, world!", '"'])).toBe(
      'print("Hello, world!"|)',
    );
    expect(typed({}, ['"""Doc."""'])).toBe('"""Doc."""|');
    // A string with the colour of a command.
    expect(typed({}, ['("', deleteNext, 'Hi!"'], ["shellscript", shell])).toBe('("Hi!"|)');
    // An escape has a scope of its own.
    expect(typed({}, ['f("', deleteNext, 'a\\n, b!"'])).toBe('f("a\\n, b!"|)');
  });

  it("indents after a bracket and the language's own texts, and a closing bracket goes back", () => {
    const syntax = { indentUnit: "    ", indentAfter: [":", "do"] };
    expect(typed(syntax, ["f {", enter, "a", enter])).toBe("f {\n    a\n    |\n}");
    expect(typed({ ...syntax, quotes: [] }, ["def f():  # so", enter, "x", enter, "y"])).toBe(
      "def f():  # so\n    x\n    y|",
    );
    expect(typed(syntax, ["do", enter, "undo", enter])).toBe("do\n    undo\n    |");
    // In a comment and in a string they are text.
    expect(typed(syntax, ["# a:", enter])).toBe("# a:\n|");
    expect(typed({ ...syntax, quotes: [] }, ['"a:', enter])).toBe('"a:\n|');
    // A symbol of that name is a value; code within one is code.
    for (const grammar of [["ruby", ruby] as const, ["elixir", elixir] as const]) {
      expect(typed(syntax, ["x = :do", enter], grammar)).toBe("x = :do\n|");
      expect(typed(syntax, ["f x do", enter], grammar)).toBe("f x do\n    |");
    }
    expect(typed({ quotes: [] }, [':"a#{f(', deleteNext, deleteNext, enter], ["ruby", ruby])).toBe(
      ':"a#{f(\n  |',
    );
    // The brackets of a list of symbols are no name.
    for (const list of ["%i[", "%I(", "%s("])
      expect(typed({}, [`k = ${list}`, enter, "do"], ["ruby", ruby])).toBe(
        `k = ${list}\n  do|\n${list.endsWith("[") ? "]" : ")"}`,
      );
    // The bracket is typed on the line of its own that Enter made.
    const block = { ...syntax, brackets: [["{", "}"] as [string, string]] };
    expect(typed(block, ["  {", deleteNext, enter, "a", enter, "}"])).toBe("  {\n      a\n  }|");
  });

  it("indents inside a bracket that a line leaves open, and comes back after it (D236)", () => {
    /** The text as it is typed, line by line, with nothing of its own indent. */
    const lines = (syntax: Parameters<typeof typed>[0], text: string) =>
      typed(
        syntax,
        text.split("\n").flatMap((line, i) => (i ? [enter, line.trim()] : [line])),
      ).replace("|", "");
    const lisp = { brackets: [["(", ")"] as [string, string]] };
    const python = { indentUnit: "    ", indentAfter: [":"] };
    const cases: [Parameters<typeof typed>[0], string][] = [
      // Each closing bracket is there already as it is typed, and none is left over.
      [
        lisp,
        `(defun average (numbers)
  (let ((total 0)
    (count 0))
    (if (> total 0)
      total
      0)))
(average 1)`,
      ],
      [{}, "f(a,\n  b, [c,\n    d],\n  e)\ng"],
      // By the line, not by how many brackets it has.
      [{}, "f(g([1,\n  2]))\nh"],
      // The body of a head of several lines, and an indent that the reader chose.
      [python, "def f(xs,\n    ys):\n    return sum(xs,\n        ys)"],
      // One without a partner (a shell's `case`), also inside a block.
      [{}, "a) b\nc"],
      [{ indentAfter: ["in"] }, "f() { g\n  case x in\n    a) b\n    c\n}\nd"],
      [{ brackets: [["<<", ">>"] as [string, string]] }, "<<a,\n  b>>\nc"],
      // A bracket that is a word is no part of another one.
      [
        { brackets: [["begin", "end"] as [string, string]] },
        "begin append\n  the_end beginning\n  end\nc",
      ],
      // The longer of two brackets that begin alike.
      [
        {
          brackets: [
            ["(", ")"],
            ["(*", "*)"],
          ],
        },
        "(*a,\n  b*)\nc",
      ],
    ];
    for (const [syntax, text] of cases) expect(lines(syntax, text)).toBe(text);
    // In a comment and in a string they are text; the `)` is the one the editor adds.
    for (const text of ["# (a", '"(a"'])
      expect(typed({ quotes: [] }, [text, enter])).toBe(`${text}\n|)`);
    // So they are as a character, which the grammars name and the default look does not colour.
    const caml = ["ocaml", ocaml] as const;
    expect(typed({ quotes: [] }, ["let x = c = '('", deleteNext, enter], caml)).toBe(
      "let x = c = '('\n|",
    );
    expect(typed({ quotes: [] }, ["f '(", deleteNext, "' (a,", enter], caml)).toBe(
      "f '(' (a,\n  |)",
    );
    expect(typed({}, ["(char=? c #\\()", deleteNext, enter], ["scheme", scheme])).toBe(
      "(char=? c #\\()\n|",
    );
    // Prose is no exception: the text after the bracket is within it.
    expect(typed({}, ["As said (", enter, "or not"])).toBe("As said (\n  or not|\n)");
    // Before the last bracket of a block that has lines of its own, that one goes back.
    expect(typed({}, ["f {", enter, "a", deleteNext, enter])).toBe("f {\n  a\n|}");
  });
});

it("colours what follows a line longer than CodeMirror reads by that line's end (D9)", () => {
  const grammars = ocaml as unknown as Grammar[];
  const highlighter = new Highlighter(grammars, { translate, tokenizeTimeLimit: 0 });
  // CodeMirror stops at the first token after 10 000 characters; the comment opens behind them.
  const long = `${"let ".repeat(3000)}(* a`;
  const state = EditorState.create({
    doc: `${long}\nstill let`,
    extensions: textmate(highlighter, "ocaml"),
  });
  const classes: string[] = [];
  highlightTree(
    ensureSyntaxTree(state, state.doc.length, 5000) as never,
    { style: (tags) => highlightingFor(state, tags) },
    (_from, _to, cls) => classes.push(cls),
    long.length + 1,
  );
  expect(classes).toEqual([expect.stringContaining("pg-t-comment")]);
});
