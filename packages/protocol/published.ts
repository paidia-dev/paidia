// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `METHOD` as `@paidia/protocol` and `@paidia/core` publish it: the same frozen rows as
 * `methods.ts`, typed by `Published` (D159). The kernel and the core read the rows of `methods.ts`,
 * whose types keep each admission as written.
 */
import { type Published, METHOD as ROWS } from "./methods.ts";

/** The methods, by the name code gives them (`methods.ts`), with their policy typed widely. */
export const METHOD: Published<typeof ROWS> = ROWS;
