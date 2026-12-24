import { closeBrackets, insertBracket } from "@codemirror/autocomplete";
import { EditorState, type Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { expect, test, vi } from "vitest";
import { askNext, signatureShown, typedTrigger } from "./signature.ts";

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
  // A completion's bracket is one too, before the place it selects (D207).
  const completed = state.update({
    changes: { from: 0, to: 1, insert: "fun(x)" },
    selection: { anchor: 4, head: 5 },
    userEvent: "input.complete",
  });
  expect(typedTrigger(completed, ["(", ","])).toBe("(");
});

test("the signature the reader went to stays while the server names it, then the server's is shown (D187)", () => {
  const answer = {
    signatures: [
      { label: "f(a)", parameters: [] },
      { label: "f(a, b)", parameters: [] },
    ],
    activeSignature: 0,
    activeParameter: 0,
  };
  expect([undefined, "f(a, b)", "g(a)"].map((chosen) => signatureShown(answer, chosen))).toEqual([
    0, 1, 0,
  ]);
});

test("while the server thinks about a signature, the next question waits for the reader's pause (D229)", () => {
  vi.useFakeTimers();
  // A server that does not answer: what it was asked, by the signal of each question.
  const questions: AbortSignal[] = [];
  const session = {
    capabilities: { signatureHelp: true },
    signatureHelp: (_at: unknown, { signal }: { signal: AbortSignal }) => {
      questions.push(signal);
      return new Promise(() => {});
    },
  };
  const view = { state, plugin: () => ({ session, sync() {} }) } as unknown as EditorView;
  askNext(view, {});
  expect(questions).toHaveLength(1);
  // Five keys, each sooner than a pause after the one before: the first question is given up at once.
  for (let key = 0; key < 5; key++) {
    askNext(view, {});
    vi.advanceTimersByTime(100);
  }
  expect(questions.map((signal) => signal.aborted)).toEqual([true]);
  vi.advanceTimersByTime(50);
  expect(questions.map((signal) => signal.aborted)).toEqual([true, false]);
  vi.useRealTimers();
});
