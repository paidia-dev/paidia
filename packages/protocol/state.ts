// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The state of a program (docs/protocol.md §5.3, docs/plan.md D256): named values in groups, such as the
 * registers of a processor and its stack, or the environment and the store of an abstract machine. A value that
 * has just changed says what it was.
 */
import { range } from "./range.ts";
import { array, type Infer, literal, object, oneOf, optional, string, union } from "./schema.ts";

/** The most groups one item of the state kind holds. */
export const MAX_STATE_GROUPS: number = 32;

/** The most cells of one group. */
export const MAX_STATE_CELLS: number = 1000;

/** The longest title of a group, and the longest name and note of a cell, in UTF-16 code units. */
export const MAX_STATE_NAME_LENGTH: number = 256;

/** The longest value of a cell, in UTF-16 code units. */
export const MAX_STATE_VALUE_LENGTH: number = 4096;

const words = string({ maxLength: MAX_STATE_NAME_LENGTH });
const value = string({ maxLength: MAX_STATE_VALUE_LENGTH });

const cell = object({
  /** The register, the variable or the address; a place of a stack may have none. */
  name: optional(words),
  value,
  /** The value before, where it has just changed; `null` where there was none. */
  was: optional(union([value, literal(null)])),
  /** What the value is, in a few words: the function an address lies in, another way to write a number. */
  note: optional(words),
  /** The part of the document it is about. */
  range: optional(range),
});
export type StateCell = Infer<typeof cell>;

const group = object({
  title: optional(words),
  /** How it is drawn: cells in columns (`grid`, the default), or one on the other, the first on top (`stack`). */
  layout: optional(oneOf(["grid", "stack"] as const)),
  cells: array(cell, { maxItems: MAX_STATE_CELLS }),
});
export type StateGroup = Infer<typeof group>;

/** The state kind's data. */
export const state = object({ groups: array(group, { maxItems: MAX_STATE_GROUPS }) });
export type State = Infer<typeof state>;

/** The state kind. */
export const STATE_KIND = "application/vnd.playground.state+json";

/** A cell on one line, as its text and its Markdown have it: `rax: 6 (0x6), was 3`. */
export function stateLine({ name, value, was, note }: StateCell): string {
  const line = [
    name ? `${name}: ` : "",
    value,
    note ? ` (${note})` : "",
    was === undefined ? "" : was === null ? ", new" : `, was ${was}`,
  ].join("");
  return line.split(/\r\n?|\n/).join(" ");
}
