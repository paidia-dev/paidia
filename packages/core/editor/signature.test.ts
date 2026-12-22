import { closeBrackets, insertBracket } from "@codemirror/autocomplete";
import { EditorState, type Transaction } from "@codemirror/state";
import { expect, test } from "vitest";
import { typedTrigger } from "./signature.ts";

const state = EditorState.create({
  doc: "f",
  selection: { anchor: 1 },
  extensions: closeBrackets(),
});

test("a typed `(` asks for the signature, also with the bracket that closes it", () => {
  const closed = insertBracket(state, "(") as Transaction;
  expect(closed.state.doc.toString()).toBe("f()");
  expect(typedTrigger(closed, ["(", ","])).toBe("(");

  const typed = state.update({ changes: { from: 1, insert: "," }, selection: { anchor: 2 } });
  expect(typedTrigger(typed, ["(", ","])).toBe(",");
  const pasted = state.update({ changes: { from: 1, insert: "(1" }, selection: { anchor: 3 } });
  expect(typedTrigger(pasted, ["(", ","])).toBeUndefined();
});
