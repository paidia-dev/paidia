// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The characters that change the order in which the text after them is drawn, up to the character that
 * ends it: the bidirectional embeddings and overrides (U+202A to U+202E) and isolates (U+2066 to
 * U+2069), as ranges for a class of an expression. The one list of them (docs/plan.md D242).
 */
export const TURNS = "\\u202A-\\u202E\\u2066-\\u2069";
