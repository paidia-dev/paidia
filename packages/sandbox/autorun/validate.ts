// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The autorun switch's rules (docs/plan.md D109 row 4, D123, D134): `"marked"`, the default, lets a
 * playground that carries the mark run when it comes near; `"off"` refuses every mark.
 * In the page's first script with the other switches' rules, so that `configure()` throws at the
 * call.
 */
import type { SwitchRules } from "../switch.ts";

/** The switch's key in `configure({ sandbox })` and in the build's options. */
export interface AutorunOption {
  /**
   * Whether a playground that carries the mark runs when it comes near (D109 row 4, D123).
   * `"marked"` (the default): the page's own text runs, only where the page says `autorun`;
   * `"off"`: every mark is refused, for a site that takes markup from strangers. The build must
   * be given the same value (`--autorun off`).
   */
  autorun?: "marked" | "off";
}

export function validateAutorun(value: unknown, what = "autorun"): "marked" | "off" {
  if (value === "marked" || value === "off") return value;
  throw new TypeError(
    value === false
      ? `${what} false is gone: the default "marked" runs only what the page marks \`autorun\`; use "off" to refuse every mark`
      : `${what} ${JSON.stringify(value)} must be "marked" or "off"`,
  );
}

/** Unlike the others, its page side serves the default: the rules of when a marked playground runs. */
export const autorun = Object.freeze<SwitchRules<"marked" | "off", "autorun">>({
  id: "autorun",
  default: "marked",
  validate: validateAutorun,
  stricter: (next, current) => next === current || next === "off",
  describe: (value) => value,
  remedy: "give `paidia site --autorun off` and configure the same value",
  loads: (value) => value === "marked",
  at: "use",
  hook: "autorun",
});
