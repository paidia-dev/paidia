// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Stepping, checking, the lines in view and a tag's detail (docs/protocol.md §5.2.1, docs/plan.md
 * D95): what the four optional methods carry. Each is negotiated: a side sends none until the other
 * named its feature (`steps`, `checking`, `viewRange`, `inspect`). Their rows are in `methods.ts`.
 */
import { outputId, position, range } from "./outputs.ts";
import { array, type Infer, number, object, oneOf, optional, string, union } from "./schema.ts";

const textDocument = object({ uri: string({ maxLength: 2048 }) });

/**
 * `playground/step` (worker feature `steps`): moves the checked text, which is everything before a
 * position of the document. `from` is where the host holds it now (absent: nothing is checked
 * yet); `to` is one step on or back, or the place to check up to.
 */
export const stepParams = object({
  textDocument,
  from: optional(position),
  to: union([oneOf(["next", "previous"] as const), position]),
});
export type StepParams = Infer<typeof stepParams>;

/** Where the checked text ends now: the start of the document when nothing is checked. */
export const stepResult = object({ position });
export type StepResult = Infer<typeof stepResult>;

/**
 * `playground/inspect` (worker feature `inspect`): the detail of one tag (`tag`, its id) of an item
 * (`item`, its id) of an output.
 */
export const inspectParams = object({
  output: outputId,
  textDocument,
  item: string({ minLength: 1, maxLength: 256 }),
  tag: string({ minLength: 1, maxLength: 256 }),
});
export type InspectParams = Infer<typeof inspectParams>;

/** The longest Markdown of a tag's detail (`playground/inspect`), in UTF-16 code units. */
export const MAX_INSPECT_CONTENTS_LENGTH: number = 65_536;

/**
 * The detail: Markdown of at most `MAX_INSPECT_CONTENTS_LENGTH`, which the host shows as it shows a
 * hover's (as text where the page or the code asks for text), and the range of the document the tag
 * stands for.
 */
export const inspectResult = object({
  contents: string({ maxLength: MAX_INSPECT_CONTENTS_LENGTH }),
  definition: optional(range),
});
export type InspectResult = Infer<typeof inspectResult>;

/** `playground/viewRange` (worker feature `viewRange`): the lines the reader sees, after a scroll rests. */
export const viewRangeParams = object({ textDocument, range });
export type ViewRangeParams = Infer<typeof viewRangeParams>;

/**
 * The most ranges one `playground/checking` names: a message with more is refused whole. A
 * worker merges ranges that touch or overlap first (`serve()` does), so a gutter bar's few spans
 * fit.
 */
export const MAX_CHECKING_RANGES: number = 100;

/**
 * `playground/checking` (host feature `checking`): the ranges the worker has not finished checking,
 * in the document as of `version`; none when all is checked.
 */
export const checkingParams = object({
  textDocument: object({
    uri: string({ maxLength: 2048 }),
    version: optional(number({ integer: true })),
  }),
  ranges: array(range, { maxItems: MAX_CHECKING_RANGES }),
});
export type CheckingParams = Infer<typeof checkingParams>;
