// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * An `image/svg+xml` item in the page's colours (docs/plan.md D39). The host
 * draws it as an `<img>`, which sees no page CSS, so before drawing it
 * replaces each `var(--pg-<name>)` (with or without a fallback) by the
 * value that token has where the item is shown, and `currentColor` by the
 * text colour there. A package writes `fill="var(--pg-fg)"` or
 * `stroke="currentColor"`, and its SVG follows the site's theme. The values
 * are the view's to read (`view/tokens.ts`): this module takes no DOM node.
 */

/** The blanks before a fallback are in its group: two repetitions beside each other would share them out in every way. */
const TOKEN = /var\(\s*--pg-([a-z0-9-]+)\s*(?:,([^()]*(?:\([^()]*\)[^()]*)*))?\)/gi;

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
