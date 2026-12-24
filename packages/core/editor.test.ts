/**
 * The guard of the editor's prefix (docs/plan.md D49, D157), on a CodeMirror state with no view: a
 * change that reaches from the prefix into the code is made on the code alone only when it is the
 * reader's typing over a selection; any other is refused whole, never cut. And the manifest's `editor`,
 * of which every field has a reader.
 */
import { ensureSyntaxTree, highlightingFor } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { highlightTree } from "@lezer/highlight";
import ocaml from "@shikijs/langs/ocaml";
import { describe, expect, it } from "vitest";
import { editorSyntax } from "../protocol/manifest.ts";
import { prefixGuard, syntaxExtension, textmate } from "./editor.ts";
import { codeReader } from "./editor/code.ts";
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

it("has a reader for every field of the manifest's editor (D9)", () => {
  // The editor's options carry these, and its keys do not go by them yet.
  const carried = ["brackets", "comments", "indentAfter", "quotes"];
  const read: string[] = [];
  syntaxExtension(
    new Proxy({}, { get: (_, field) => void (typeof field === "string" && read.push(field)) }),
  );
  expect([...read, ...carried].sort()).toEqual(Object.keys(editorSyntax.args[0] as object).sort());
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
