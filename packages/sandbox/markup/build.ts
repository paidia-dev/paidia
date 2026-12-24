// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the markup switch makes at build time (docs/plan.md D109 rows 13 and 29, D122): the
 * value from a flag and the record `index.json` keeps of it. Node only.
 */
import type { SwitchBuild } from "../switch.ts";

export const markupBuild = Object.freeze<SwitchBuild<"html" | "text">>({
  flag: Object.freeze({ choices: Object.freeze(["text"] as const) }),
  record: (value) => (value === "text" ? value : undefined),
});
