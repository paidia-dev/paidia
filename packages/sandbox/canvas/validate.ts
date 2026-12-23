// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The canvas switch's rules (docs/plan.md D203): `"off"`, the default, gives no program a canvas;
 * `"on"` lets a program of the site's own code draw on one while it runs, and read the keys and the
 * pointer of a reader who gives it the focus. In the page's first script with the other switches'
 * rules, so that `configure()` throws at the call.
 */
import type { SwitchRules } from "../switch.ts";

/** The values: the default, and a canvas for the site's own code. */
export type CanvasSwitch = "off" | "on";

/** The switch's key in `configure({ sandbox })` and in the build's options. */
export interface CanvasOption {
  /**
   * Whether a running program may draw on a canvas (D203). `"off"` (the default): none does, and a
   * package shows a still picture. `"on"`: a program of the site's own code and packages draws and
   * moves for as long as it runs, and reads the keys and the pointer while the reader has the focus
   * on the canvas. Foreign code and a package on a remote never have one. The build must be given
   * the same value (`--canvas on`).
   */
  canvas?: "off" | "on";
}

export function validateCanvas(value: unknown, what = "canvas"): CanvasSwitch {
  if (value === "off" || value === "on") return value;
  throw new TypeError(`${what} ${JSON.stringify(value)} must be "off" or "on"`);
}

export const canvas = Object.freeze<SwitchRules<CanvasSwitch, "canvas">>({
  id: "canvas",
  default: "off",
  validate: validateCanvas,
  stricter: (next, current) => next === current || next === "off",
  describe: (value) => value,
  remedy: "give `paidia site --canvas on` and configure the same value",
  loads: (value) => value === "on",
  at: "use",
  hook: "canvas",
});
