// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What `paidia verify` says of the renderers switch's record (docs/plan.md D109 row 12, D119):
 * its value, as the page must configure it. Node only.
 */
import { type Renderers, renderersKey } from "../../protocol/renderers.ts";

/** The record as a line for the report. */
export const recordSummary = (recorded: unknown): string =>
  `renderers ${renderersKey(recorded as Renderers | undefined)}`;
