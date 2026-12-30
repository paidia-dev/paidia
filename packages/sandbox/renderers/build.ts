// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the renderers switch makes at build time (docs/plan.md D109 row 12, D119): the value
 * from a flag, the record `index.json` keeps of it, the note for a package that declares
 * renderers the site has not allowed, and for one it has allowed whose renderer compiles WebAssembly
 * the frame document that lets it, `frame/renderers/wasm/<hash>.html` (D273). A directory without
 * such a package gets no such document. Node only.
 */
import type { Renderers } from "../../protocol/renderers.ts";
import { writeFrame } from "../frame/copies.ts";
import type { SwitchBuild } from "../switch.ts";
import { withWasm } from "./policy.ts";

/** Whether the package `id` draws with its own renderers at `value`. */
const allows = (value: "built-in" | Renderers, id: string): boolean =>
  value === "package" || (value !== "built-in" && value.includes(id));

export const renderersBuild = Object.freeze<SwitchBuild<"built-in" | Renderers>>({
  flag: Object.freeze({ value: "package|<id>", multiple: true }),
  parse(texts) {
    if (texts.length === 1 && texts[0] === "package") return "package";
    const wrong = texts.find((id) => id === "package" || !/^[a-z][a-z0-9-]*$/.test(id));
    if (wrong !== undefined)
      throw new Error(
        `--renderers takes package alone, or a package's id, once for each package, not ${wrong}`,
      );
    return texts;
  },
  record: (value) => (value === "built-in" ? undefined : value),
  packageFrames: async (value, packages, { frames, ...at }) => {
    const asks = packages.some(
      ({ id, renderers }) => allows(value, id) && renderers?.some((r) => r.policy === "wasm"),
    );
    if (!asks || frames.render === undefined) return undefined;
    const wasm = await writeFrame("renderers/wasm", frames.render.path, at, withWasm);
    return { listed: "rendererFrames", frames: { wasm } };
  },
  note(manifest, value) {
    if (!manifest.renderers || manifest.renderers.length === 0) return undefined;
    if (allows(value, manifest.id)) return undefined;
    return `${manifest.id} declares renderers (${manifest.renderers.map((r) => r.kind).join(", ")}); they draw only on a site that allows them: paidia site --renderers package (or --renderers ${manifest.id}), and configure({ sandbox: { renderers } }) to match`;
  },
});
