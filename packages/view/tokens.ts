// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The page's design tokens where an item is shown (docs/plan.md D39, D132, D140): what a renderer
 * frame and an SVG item are given. The view reads them, since it is the one in the page; the
 * kernel only bounds what it hands a frame, and `data` only puts values in place (`themeSvg`).
 */
import { themeSvg } from "../data/svg.ts";

/**
 * The value of design token `name` (without `--pg-`) at `element`: the page's `--pg-<name>`, else
 * the default `--pgd-<name>`. A `light-dark()` or `color-mix()` default, or `currentColor`, stays
 * unresolved in a custom property, so a colour is read back through a probe's computed `color`.
 */
export function tokenAt(element: Element, name: string): string {
  const style = getComputedStyle(element);
  const raw =
    style.getPropertyValue(`--pg-${name}`).trim() || style.getPropertyValue(`--pgd-${name}`).trim();
  if (!/light-dark\(|color-mix\(|currentcolor/i.test(raw)) return raw;
  const probe = element.ownerDocument.createElement("span");
  probe.style.color = `var(--pg-${name}, var(--pgd-${name}))`;
  // Beside the element, not in it: an `<img>` renders no children, so a probe in one has no style.
  const parent: ParentNode = element.parentNode ?? element;
  parent.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color || raw;
}

/** The tokens `names` (`--pg-<name>`) at `element`, each that has a value. */
export function tokensAt(element: Element, names: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of names) {
    const value = tokenAt(element, name.replace(/^--pg-/, ""));
    if (value) out[name] = value;
  }
  return out;
}

/** `themeSvg` with the values computed for `element`. */
export function themeSvgFor(svg: string, element: Element): string {
  return themeSvg(svg, (name) => tokenAt(element, name), getComputedStyle(element).color);
}
