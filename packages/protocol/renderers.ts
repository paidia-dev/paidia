// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Which packages' own renderers may run (docs/plan.md D109 row 12), in a module of its own: the
 * page's `configure` compares it with what a build recorded, and must not load the validators.
 */

/**
 * Whose own renderers may run (D109 row 12): `"package"` for every site package, or package
 * ids; a build and a page that name none have built-in renderers only.
 */
export type Renderers = "package" | readonly string[];

/** `"built-in"` (none), `"package"`, or the ids joined: one string to compare and print. */
export function renderersKey(value: Renderers | "built-in" | undefined): string {
  return value === undefined
    ? "built-in"
    : typeof value === "string"
      ? value
      : [...value].sort().join(",");
}
