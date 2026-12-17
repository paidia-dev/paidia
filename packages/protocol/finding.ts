// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What a check of a package or of a built site found: one line of its report
 * (`paidia check`, `paidia exercises`, `paidia verify`).
 */
export interface Finding {
  check: string;
  ok: boolean;
  message?: string;
  /** Passed, with something the site's author should look at (`paidia verify`). */
  warning?: boolean;
}
