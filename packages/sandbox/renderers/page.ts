// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The renderers switch on the page (docs/plan.md D109 row 12, D119): which site packages'
 * own renderers the package index hands out. A page whose value is `"built-in"` never loads this.
 */
import type { PageHooks } from "../switch.ts";

export async function page(settings: "package" | readonly string[]): Promise<PageHooks> {
  return {
    renderer: (id) =>
      settings === "package" || (typeof settings !== "string" && settings.includes(id)),
  };
}
