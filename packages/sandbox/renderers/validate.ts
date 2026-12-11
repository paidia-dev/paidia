// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The renderers switch's rules (docs/plan.md D109 row 12, D119, D134): whose own renderers run.
 * In the page's first script with the other switches' rules, so that `configure()` throws at the
 * call.
 */
import { type Renderers, renderersKey } from "../../protocol/renderers.ts";
import type { SwitchRules } from "../switch.ts";

/** The switch's key in `configure({ sandbox })` and in the build's options. */
export interface RenderersOption {
  /**
   * Whose own renderers run (D109 row 12). The default `"built-in"`: none; their outputs show
   * the text that says so. `"package"`: every site package's; or a list of package ids. A foreign
   * package's never run. The build must be given the same value (`--renderers`).
   */
  renderers?: "built-in" | Renderers;
}

/** `"built-in"` (the default, none of a package's), `"package"` (every site package's) or a sorted list of package ids. */
export function validateRenderers(value: unknown, what = "renderers"): "built-in" | Renderers {
  if (value === "built-in" || value === "package") return value;
  if (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((id) => typeof id === "string" && /^[a-z][a-z0-9-]*$/.test(id))
  )
    return Object.freeze([...new Set(value as string[])].sort());
  throw new TypeError(
    value === "default"
      ? `${what} "default" is gone: a package's own renderers do not run unless you say so; use "built-in" (the default), "package" or a list of package ids`
      : `${what} ${JSON.stringify(value)} must be "built-in", "package" or a list of package ids`,
  );
}

export const renderers = Object.freeze<SwitchRules<"built-in" | Renderers, "renderer">>({
  id: "renderers",
  default: "built-in",
  validate: validateRenderers,
  stricter: (next, current) =>
    next === "built-in" ||
    current === "package" ||
    (typeof next !== "string" &&
      typeof current !== "string" &&
      next.every((id) => current.includes(id))),
  describe: renderersKey,
  remedy: "give `paidia site --renderers` and configure the same value",
  loads: (value) => value !== "built-in",
  at: "engine",
  hook: "renderer",
});
