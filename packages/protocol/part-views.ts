// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The names of the views, apart from the schemas that check them: the elements' attributes need the words
 * alone (`packages/data/attributes.ts`), and every page loads those.
 */

/**
 * The ways to show items besides the usual one (D174): `wave` draws a sound as its wave (D269), and `cells` a
 * program's state as memory cells, also in the steps of a trace (D271).
 */
export const PART_VIEWS = ["wave", "cells"] as const;
export type PartView = (typeof PART_VIEWS)[number];
