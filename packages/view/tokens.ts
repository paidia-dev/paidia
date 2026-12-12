// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The page's design tokens where an item is shown (docs/plan.md D39, D132, D140): what a renderer
 * frame is given. The view reads them, since it is the one in the page; the kernel only bounds
 * what it hands a frame.
 */
import { tokenAt } from "../data/svg.ts";

/** The tokens `names` (`--pg-<name>`) at `element`, each that has a value. */
export function tokensAt(element: Element, names: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of names) {
    const value = tokenAt(element, name.replace(/^--pg-/, ""));
    if (value) out[name] = value;
  }
  return out;
}
