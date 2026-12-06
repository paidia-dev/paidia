// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The renderers switch's value (docs/plan.md D109 row 12, D119): whose own renderers run.
 * In `define.js` with the other validators, so that `configure()` throws at the call.
 */

/** `"built-in"` (the default, none of a package's), `"package"` (every site package's) or a sorted list of package ids. */
export function validateRenderers(value: unknown): "built-in" | "package" | readonly string[] {
  if (value === "built-in" || value === "package") return value;
  if (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((id) => typeof id === "string" && /^[a-z][a-z0-9-]*$/.test(id))
  )
    return Object.freeze([...new Set(value as string[])].sort());
  throw new TypeError(
    value === "default"
      ? 'renderers "default" is gone: a package\'s own renderers do not run unless you say so; use "built-in" (the default), "package" or a list of package ids'
      : `renderers ${JSON.stringify(value)} must be "built-in", "package" or a list of package ids`,
  );
}
