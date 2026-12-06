// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The markup switch's value (docs/plan.md D109 rows 13 and 29, D122): `"html"`, the default,
 * makes a server's Markdown into nodes in the one sanitiser; `"text"` shows it as text for
 * every package and never loads the Markdown renderer. In `define.js` with the other
 * validators, so that `configure()` throws at the call.
 */

export function validateMarkup(value: unknown): "html" | "text" {
  if (value === "html" || value === "text") return value;
  throw new TypeError(`markup ${JSON.stringify(value)} must be "html" or "text"`);
}
