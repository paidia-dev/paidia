// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The renderers switch on the page (docs/plan.md D109 row 12, D119): which site packages'
 * own renderers the package index hands out, and the frame for one that compiles WebAssembly
 * (D273). A page whose value is `"built-in"` never loads this.
 */
import type { FrameVariant, PageHooks } from "../switch.ts";
import { withWasm } from "./policy.ts";

/** The document the build made for a package's renderer that compiles WebAssembly. */
export const wasmFrame: FrameVariant = Object.freeze<FrameVariant>({
  directory: "renderers",
  renders: "wasm",
  listed: (index) => index.rendererFrames?.wasm,
  missing:
    "a renderer that compiles WebAssembly: build it with `paidia site --renderers` and the package",
  text: withWasm,
});

export async function page(settings: "package" | readonly string[]): Promise<PageHooks> {
  return {
    renderer: {
      allows: (id) =>
        settings === "package" || (typeof settings !== "string" && settings.includes(id)),
      wasmFrame: () => wasmFrame,
    },
  };
}
