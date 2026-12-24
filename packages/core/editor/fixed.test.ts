/**
 * Fixed code in the editor's document (docs/plan.md D197), on a CodeMirror state with no view: the
 * prelude before the code and the text after it are lines the guard keeps, whatever makes the edit.
 * One table of edits: each is made on `pre\ncode\nafter`, whose code is `code` (offsets 4 to 8).
 */
import { EditorState, Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { prefixLayout } from "../../data/prefix.ts";
import { prefixChange, prefixExtension, prefixGuard, setLayout } from "../editor.ts";
import { createTranslator } from "../i18n.ts";
import { codeReader, readersCode } from "./code.ts";
import { FIXED_LINE, tailExtension } from "./fixed.ts";

const DOC = "pre\ncode\nafter";
const code = codeReader.of(({ doc }) => ({
  from: 4,
  to: doc.length - "\nafter".length,
  numberedFrom: 4,
}));
const state = () =>
  EditorState.create({ doc: DOC, extensions: [code, prefixGuard(), tailExtension] });

interface Edit {
  readonly name: string;
  readonly changes: { from: number; to?: number; insert?: string };
  readonly event?: string;
  /** The document after it. */
  readonly doc: string;
}

const EDITS: readonly Edit[] = [
  // The code is the reader's.
  {
    name: "typing in the code",
    changes: { from: 6, insert: "X" },
    event: "input.type",
    doc: "pre\ncoXde\nafter",
  },
  {
    name: "Enter at the end of the code's last line",
    changes: { from: 8, insert: "\n" },
    event: "input.type",
    doc: "pre\ncode\n\nafter",
  },
  {
    name: "typing at the start of the code",
    changes: { from: 4, insert: "X" },
    event: "input.type",
    doc: "pre\nXcode\nafter",
  },
  {
    name: "an edit of no event inside the code",
    changes: { from: 4, to: 8, insert: "new" },
    doc: "pre\nnew\nafter",
  },
  // Typing and deleting that reach a fixed part are cut or dropped.
  {
    name: "typing in the text after",
    changes: { from: 11, insert: "X" },
    event: "input.type",
    doc: DOC,
  },
  {
    name: "typing in the prelude",
    changes: { from: 1, insert: "X" },
    event: "input.type",
    doc: DOC,
  },
  {
    name: "Delete at the end of the code",
    changes: { from: 8, to: 9 },
    event: "delete.forward",
    doc: DOC,
  },
  {
    name: "Backspace at the start of the code",
    changes: { from: 3, to: 4 },
    event: "delete.backward",
    doc: DOC,
  },
  {
    name: "Backspace at the start of the text after",
    changes: { from: 8, to: 9 },
    event: "delete.backward",
    doc: DOC,
  },
  {
    name: "paste into the text after",
    changes: { from: 12, insert: "X" },
    event: "input.paste",
    doc: DOC,
  },
  {
    name: "a drop into the text after",
    changes: { from: 12, insert: "X" },
    event: "input.drop",
    doc: DOC,
  },
  {
    name: "typing over a selection from the code into the text after",
    changes: { from: 6, to: 14, insert: "X" },
    event: "input.type",
    doc: "pre\ncoX\nafter",
  },
  {
    name: "deleting a selection from the prelude into the text after",
    changes: { from: 0, to: 14 },
    event: "delete.selection",
    doc: "pre\n\nafter",
  },
  // An edit that is not typing is refused whole (a server's edits, a rename, do not even get here:
  // `codeChanges` refuses them); one named as input is cut to the code, so that a format or a
  // replace that reaches a fixed part leaves it alone.
  {
    name: "a completion's edit that reaches the text after",
    changes: { from: 6, to: 12, insert: "X" },
    event: "input.complete",
    doc: DOC,
  },
  {
    name: "a format that rewrites the whole document",
    changes: { from: 0, to: 14, insert: "formatted" },
    event: "input.format",
    doc: "pre\nformatted\nafter",
  },
  {
    name: "a rename in the text after",
    changes: { from: 9, to: 14, insert: "other" },
    event: "input.rename",
    doc: DOC,
  },
  {
    name: "an extension's edit of the text after",
    changes: { from: 9, to: 14, insert: "x" },
    doc: DOC,
  },
  {
    name: "an extension's edit of the prelude",
    changes: { from: 0, to: 3, insert: "x" },
    doc: DOC,
  },
  {
    name: "a replace that reaches the text after",
    changes: { from: 4, to: 14, insert: "x" },
    event: "input.replace.all",
    doc: "pre\nx\nafter",
  },
];

describe("fixed code in the document", () => {
  for (const edit of EDITS)
    it(edit.name, () => {
      const next = state().update({
        changes: edit.changes,
        ...(edit.event ? { userEvent: edit.event } : {}),
      }).state;
      expect(next.doc.toString()).toBe(edit.doc);
    });

  it("a shared text's and the page's changes that are the code's alone are made", () => {
    const next = state().update({
      changes: { from: 4, to: 8, insert: "theirs" },
      annotations: Transaction.remote.of(true),
    }).state;
    expect(next.doc.toString()).toBe("pre\ntheirs\nafter");
    expect(readersCode(next).to).toBe(10);
  });

  it("marks the lines after the code as fixed, and none of the code", () => {
    const marked: number[] = [];
    for (const set of state().facet(EditorView.decorations))
      if (typeof set !== "function") set.between(0, DOC.length, (from) => void marked.push(from));
    // The text after starts on the line after the code's last: offset 9.
    expect(marked).toEqual([9]);
    expect(FIXED_LINE).toBe("pg-fixed-line");
  });
});

describe("a prelude that comes after the editor is made (D197)", () => {
  /** What the editor's decorations make of the prefix: the fixed lines and the toggles. */
  const drawn = (state: EditorState) => {
    const found = { fixed: 0, toggles: 0, folded: 0 };
    for (const source of state.facet(EditorView.decorations)) {
      if (typeof source === "function") continue;
      for (const cursor = source.iter(); cursor.value; cursor.next()) {
        const spec = cursor.value.spec as {
          class?: string;
          widget?: { constructor: { name: string } };
        };
        if (spec.class === FIXED_LINE) found.fixed++;
        if (spec.class === "pg-prelude-line") found.folded++;
        if (spec.widget?.constructor.name === "PreludeToggle") found.toggles++;
      }
    }
    return found;
  };
  const make = () =>
    EditorState.create({
      doc: "code",
      extensions: prefixExtension(prefixLayout({}), createTranslator("en"), false, {
        prelude: true,
        tail: 0,
        numbered: true,
      }),
    });
  /** The prefix given in place, as `setPrefix` does. */
  const give = (state: EditorState, prelude: string | undefined) => {
    const layout = prefixLayout(prelude === undefined ? {} : { prelude });
    const end = state.doc.length - "code".length;
    return state.update({
      changes: { from: 0, to: end, insert: layout.text },
      effects: setLayout.of(layout),
      annotations: [prefixChange.of(true), Transaction.remote.of(true)],
    }).state;
  };

  it("is fixed lines with no toggle, whenever it is given, changed and taken away", () => {
    let state = make();
    expect(drawn(state)).toEqual({ fixed: 0, toggles: 0, folded: 0 });
    state = give(state, "a");
    expect(drawn(state)).toEqual({ fixed: 1, toggles: 0, folded: 0 });
    state = give(state, "a\nb");
    expect(drawn(state)).toEqual({ fixed: 2, toggles: 0, folded: 0 });
    state = give(state, undefined);
    expect(drawn(state)).toEqual({ fixed: 0, toggles: 0, folded: 0 });
  });
});
