// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the network switch makes at build time (docs/plan.md D105, D119): a worker frame
 * document per policy for the site's list, and the record `index.json` keeps of it. Node only.
 */
import { writeFrames } from "../frame/copies.ts";
import type { BuiltFrame, SwitchBuild } from "../switch.ts";
import { withNetwork } from "./policy.ts";

/**
 * The worker frames made for a network list (D105): each default document with its policy
 * replaced, written to `frame/network/<policy>/<hash>.html`.
 */
export const networkFrames = (
  out: string,
  frames: Record<"wasm" | "eval" | "plain", { path: string }>,
  network: readonly string[],
  prefix = "frame/",
): Promise<Record<"wasm" | "eval" | "plain", BuiltFrame>> =>
  writeFrames("network", { out, frames, prefix }, (html) => withNetwork(html, network));

export const networkBuild = Object.freeze<SwitchBuild<readonly string[]>>({
  flag: Object.freeze({ takes: "<origin>", multiple: true }),
  parse: (texts) => texts,
  record: (value) => (value.length > 0 ? value : undefined),
  frames: (value, { out, frames, prefix }) => networkFrames(out, frames, value, prefix),
});
