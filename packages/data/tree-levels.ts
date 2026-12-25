// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * How many levels of a tree are drawn, its root the first (docs/plan.md D244): the page's view and a static
 * copy stop there and say so. A browser lays out, styles and parses nested elements by calls within
 * calls, and its tab ends some hundred levels further on. The item keeps the whole tree, and so do its text,
 * a copy and a snapshot.
 */
export const TREE_LEVELS = 128;
