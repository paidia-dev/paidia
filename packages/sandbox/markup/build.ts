// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the markup switch makes at build time (docs/plan.md D109 rows 13 and 29, D122): the
 * value from a flag and the record `index.json` keeps of it. Node only.
 */
import type { SwitchBuild } from "../switch.ts";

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
