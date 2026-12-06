// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What `paidia verify` says of the markup switch's record (docs/plan.md D109 rows 13 and 29,
 * D122): its value, as the page must configure it. Node only.
 */

/** The record as a line for the report. */
export const markupSummary = (recorded: unknown): string =>
  `markup ${recorded === "text" ? "text" : "html"}`;
