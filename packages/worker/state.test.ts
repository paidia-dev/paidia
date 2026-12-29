// SPDX-License-Identifier: MIT OR Apache-2.0
import { expect, test } from "vitest";
import { checkItem, STATE_KIND, type StateGroup } from "../protocol/public.ts";
import { stateChanges } from "./state.ts";

const state = (registers: Record<string, string>, stack: string[]): StateGroup[] => [
  {
    title: "Registers",
    cells: Object.entries(registers).map(([name, value]) => ({ name, value })),
  },
  { title: "Stack", layout: "stack", cells: stack.map((value) => ({ value })) },
];

test("a changed cell says what it was, a new one that it is new; a push changes one cell (D256)", () => {
  const before = state({ rax: "1", rdi: "3" }, ["a"]);
  expect(stateChanges(before)).toEqual(before);
  const groups = stateChanges(state({ rax: "6", rdi: "3", rsi: "0" }, ["b", "a"]), before);
  expect(groups.map(({ cells }) => cells)).toEqual([
    [
      { name: "rax", value: "6", was: "1" },
      { name: "rdi", value: "3" },
      { name: "rsi", value: "0", was: null },
    ],
    [{ value: "b", was: null }, { value: "a" }],
  ]);
  expect(typeof checkItem({ kind: STATE_KIND, data: { groups } })).toBe("object");
});
