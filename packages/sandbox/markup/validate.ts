// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The markup switch's rules (docs/plan.md D109 rows 13 and 29, D122, D134): `"html"`, the default,
 * makes a server's Markdown into nodes in the one sanitiser; `"text"` shows it as text for
 * every package and never loads the Markdown renderer. In the page's first script with the other
 * switches' rules, so that `configure()` throws at the call.
 */
import type { SwitchRules } from "../switch.ts";

/** The switch's key in `configure({ sandbox })` and in the build's options. */
export interface MarkupOption {
  /**
   * How a server's Markdown is shown (D109 rows 13 and 29, D122). `"html"` (the default): made
   * into nodes by the one sanitiser, with a link showing its host. `"text"`: the Markdown as
   * text for every package, and the Markdown renderer never loads; for a site that would
   * rather show no formatting at all. The build must be given the same value (`--markup text`).
   */
  markup?: "html" | "text";
}

export function validateMarkup(value: unknown, what = "markup"): "html" | "text" {
  if (value === "html" || value === "text") return value;
  throw new TypeError(`${what} ${JSON.stringify(value)} must be "html" or "text"`);
}

export const markup = Object.freeze<SwitchRules<"html" | "text", "markup">>({
  id: "markup",
  default: "html",
  validate: validateMarkup,
  stricter: (next, current) => next === current || next === "text",
  describe: (value) => value,
  remedy: "give `paidia site --markup text` and configure the same value",
  loads: (value) => value === "text",
  at: "use",
  hook: "markup",
});
