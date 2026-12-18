// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The rare item views behind one chunk (docs/plan.md D140, D157): each is under about 1 kB and
 * loads on an occasion of its own, so they share one `import()` target, one row of the chunk table
 * and one request. The source stays a file per view; `table.ts` loads this module for each kind.
 */
export { default as table } from "./view-table.ts";
export { default as tree } from "./view-tree.ts";
export { default as verdicts } from "./view-verdicts.ts";
