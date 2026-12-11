// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the autorun switch makes at build time (docs/plan.md D109 row 4, D123): the value from
 * a flag and the record `index.json` keeps of it. Node only.
 */
import type { SwitchBuild } from "../switch.ts";

/** The value a flag or option gives: `marked` (the default) or `off`. */
export function parseAutorun(value: string): "off" {
  if (value === "off") return value;
  throw new Error(
    value === "marked"
      ? 'autorun "marked" is the default: leave --autorun out, or give "off" to refuse every mark'
      : `autorun takes "off", got "${value}"`,
  );
}

/** What `index.json`'s `sandbox` records for the value: nothing for the default. */
export const autorunRecord = (autorun: "off" | undefined): Record<string, unknown> =>
  autorun === "off" ? { autorun: "off" } : {};

export const autorunBuild = Object.freeze<SwitchBuild<"marked" | "off">>({
  flag: Object.freeze({ takes: "off" }),
  parse([text = ""]) {
    if (text === "off") return text;
    throw new Error(
      text === "marked"
        ? 'autorun "marked" is the default: leave --autorun out, or give "off" to refuse every mark'
        : `autorun takes "off", got "${text}"`,
    );
  },
  record: (value) => (value === "off" ? value : undefined),
});
