// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What `paidia verify` says of the autorun switch's record (docs/plan.md D109 row 4, D123):
 * its value, as the page must configure it. Node only.
 */

/** The record as a line for the report. */
export const autorunSummary = (recorded: unknown): string =>
  `autorun ${recorded === "off" ? "off" : "marked"}`;
