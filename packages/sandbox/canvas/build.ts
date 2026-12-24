// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the canvas switch makes at build time (docs/plan.md D203): the value from a flag and the
 * record `index.json` keeps of it. It changes no frame document and no policy. Node only.
 */
import type { SwitchBuild } from "../switch.ts";
import type { CanvasSwitch } from "./validate.ts";

export const canvasBuild = Object.freeze<SwitchBuild<CanvasSwitch>>({
  flag: Object.freeze({ choices: Object.freeze(["on"] as const) }),
  record: (value) => (value === "on" ? value : undefined),
});
