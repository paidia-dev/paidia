// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The threads switch's rules (docs/plan.md D109 row 31, D160): whether a site package's variant
 * that needs threads may run in a frame isolated by `Document-Isolation-Policy`. In the page's first
 * script with the other switches' rules; no imports but types.
 */
import type { SwitchRules } from "../switch.ts";

/** The values: the default, and no isolated frame on the site. */
export type Threads = "auto" | "off";

/** The switch's key in `configure({ sandbox })` and in the build's options. */
export interface ThreadsOption {
  /**
   * `"auto"` (default): a variant of the site's own packages that needs threads
   * (`requires: ["threads"]`) runs where its frame can be isolated; that frame is as contained as
   * every other, but its programs share memory, which also gives them a precise clock. `"off"`:
   * no frame is isolated, and the package's next variant runs. Foreign code never has threads.
   * The build must be given the same value (`paidia site --threads off`).
   */
  threads?: "auto" | "off";
}

export function validateThreads(given: unknown, what = "threads"): Threads {
  if (given === "auto" || given === "off") return given;
  throw new TypeError(`${what} ${JSON.stringify(given)} must be "auto" or "off"`);
}

export const threads = Object.freeze<SwitchRules<Threads, "isolated">>({
  id: "threads",
  default: "auto",
  validate: validateThreads,
  stricter: (next, current) => next === "off" || next === current,
  describe: (value) => value,
  remedy: "give `paidia site` (`--threads off`) and configure the same value",
  loads: (value) => value === "auto",
  at: "use",
  hook: "isolated",
});
