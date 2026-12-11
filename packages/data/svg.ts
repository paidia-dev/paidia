// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * An `image/svg+xml` item in the page's colours (docs/plan.md D39). The host
 * draws it as an `<img>`, which sees no page CSS, so before drawing it
 * replaces each `var(--pg-<name>)` (with or without a fallback) by the
 * value that token has where the item is shown, and `currentColor` by the
 * text colour there. A package writes `fill="var(--pg-fg)"` or
 * `stroke="currentColor"`, and its SVG follows the site's theme.
 */

const TOKEN = /var\(\s*--pg-([a-z0-9-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/gi;

/** A value as attribute text: what could end an attribute or start markup is escaped. */
const escapeValue = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

/**
 * The SVG with `var(--pg-…)` and `currentColor` resolved. `token(name)`
 * gives a token's value (empty or undefined if unset); then the fallback
 * written in the SVG stays, else the token is left as it was.
 */
export function themeSvg(
  svg: string,
  token: (name: string) => string | undefined,
  color: string | undefined,
): string {
  const themed = svg.replace(TOKEN, (whole, name: string, fallback: string | undefined) => {
    const value = token(name.toLowerCase())?.trim();
    if (value) return escapeValue(value);
    return fallback === undefined ? whole : fallback.trim();
  });
  return color ? themed.replace(/\bcurrentColor\b/gi, escapeValue(color)) : themed;
}

/**
 * The value of design token `name` (without `--pg-`) at `element`: the page's
 * `--pg-<name>`, else the default `--pgd-<name>`. A `light-dark()` or
 * `color-mix()` default, or `currentColor`, stays unresolved in a custom
 * property, so a colour is read back through a probe's computed `color`.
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

/** `themeSvg` with the values computed for `element`. */
export function themeSvgFor(svg: string, element: Element): string {
  return themeSvg(svg, (name) => tokenAt(element, name), getComputedStyle(element).color);
}
