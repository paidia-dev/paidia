// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the renderers switch makes at build time (docs/plan.md D109 row 12, D119): the value
 * from a flag, the record `index.json` keeps of it, and the note for a package that declares
 * renderers the site has not allowed. Node only.
 */
import type { Renderers } from "../../protocol/renderers.ts";
import type { SwitchBuild } from "../switch.ts";

export const renderersBuild = Object.freeze<SwitchBuild<"built-in" | Renderers>>({
  flag: Object.freeze({ takes: "package|<ids>" }),
  parse([text = ""]) {
    if (text === "package") return text;
    const ids = text.split(",");
    if (!ids.every((id) => /^[a-z][a-z0-9-]*$/.test(id)))
      throw new Error(`renderers takes "package" or package ids joined by commas, got "${text}"`);
    return ids;
  },
  record: (value) => (value === "built-in" ? undefined : value),
  note(manifest, value) {
    if (!manifest.renderers || manifest.renderers.length === 0) return undefined;
    if (value === "package" || (value !== "built-in" && value.includes(manifest.id)))
      return undefined;
    return `${manifest.id} declares renderers (${manifest.renderers.map((r) => r.kind).join(", ")}); they draw only if the site allows them: paidia site --renderers package (or --renderers ${manifest.id}), and configure({ sandbox: { renderers } }) to match`;
  },
});
