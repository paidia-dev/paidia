// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Which packages' own renderers may run (docs/plan.md D109 row 12), in a module of its own: the
 * renderers switch's rules import it, and they are in the page's first script, which must not load
 * the schemas and validators of this package.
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
