// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the autorun switch makes at build time (docs/plan.md D109 row 4, D123): the value from
 * a flag and the record `index.json` keeps of it. Node only.
 */
import type { SwitchBuild } from "../switch.ts";

export const autorunBuild = Object.freeze<SwitchBuild<"marked" | "off">>({
  flag: Object.freeze({ choices: Object.freeze(["off"] as const) }),
  record: (value) => (value === "off" ? value : undefined),
});
