// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the markup switch makes at build time (docs/plan.md D109 rows 13 and 29, D122): the
 * value from a flag and the record `index.json` keeps of it. Node only.
 */
import type { SwitchBuild } from "../switch.ts";

/** The value a flag or option gives: `text` (`html` is the default and is left out). */
export function parseMarkup(value: string): "text" {
  if (value === "text") return value;
  throw new Error(
    value === "html"
      ? 'markup "html" is the default: leave --markup out, or give "text" to show a server\'s Markdown as text'
      : `markup takes "text", got "${value}"`,
  );
}

/** What `index.json`'s `sandbox` records for the value: nothing for the default. */
export const markupRecord = (markup: "text" | undefined): Record<string, unknown> =>
  markup === "text" ? { markup: "text" } : {};

export const markupBuild = Object.freeze<SwitchBuild<"html" | "text">>({
  flag: Object.freeze({ takes: "text" }),
  parse([text = ""]) {
    if (text === "text") return text;
    throw new Error(
      text === "html"
        ? 'markup "html" is the default: leave --markup out, or give "text" to show a server\'s Markdown as text'
        : `markup takes "text", got "${text}"`,
    );
  },
  record: (value) => (value === "text" ? value : undefined),
});
