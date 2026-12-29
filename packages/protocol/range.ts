// SPDX-License-Identifier: MIT OR Apache-2.0
/** LSP's shapes of a place in a document, the few the protocol carries. */
import { type Infer, number, object } from "./schema.ts";

export const position = object({
  line: number({ integer: true, minimum: 0 }),
  character: number({ integer: true, minimum: 0 }),
});
export const range = object({ start: position, end: position });
export type Range = Infer<typeof range>;
