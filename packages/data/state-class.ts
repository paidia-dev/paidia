// SPDX-License-Identifier: MIT OR Apache-2.0
/** How a group of a program's state is drawn, by the pane and by the static page alike (docs/plan.md D256). */
import type { State } from "../protocol/state.ts";

/** The longest name that leaves room for a 64-bit address in two columns on a phone. */
const SHORT = 5;
/** The longest name that leaves room for a value of some digits in a column of the usual width. */
const USUAL = 12;

/** The classes of a group: a stack, or columns, which are as wide as its longest name asks for. */
export function stateGroupClass({ layout, cells }: State["groups"][number]): string {
  if (layout === "stack") return "pg-state-group pg-state-stack";
  const longest = Math.max(0, ...cells.map(({ name = "" }) => name.length));
  if (longest <= SHORT) return "pg-state-group pg-state-short";
  return longest > USUAL ? "pg-state-group pg-state-long" : "pg-state-group";
}
