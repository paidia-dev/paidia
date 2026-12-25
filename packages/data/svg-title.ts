// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What an `image/svg+xml` item says of itself: its words, the image's text alternative (docs/plan.md
 * D185), and how wide it is where the browser cannot tell (D236).
 */
import { oneLine } from "./one-line.ts";

/** How much of an SVG is searched for its title. */
const SEARCHED = 65_536;

/**
 * A piece of XML: a comment, CDATA, an instruction, a declaration, a tag, or text. A tag's name is
 * taken whole: a shorter one, tried for a tag that never ends, would be read to the end each time. For
 * the same reason a comment or CDATA that never ends is neither a declaration nor a tag.
 */
const PIECE =
  /<!--.*?-->|<!\[CDATA\[(.*?)\]\]>|<\?.*?\?>|<!(?!--|\[CDATA\[)[^[>]*(?:\[.*?\]\s*)?>|<(\/?)(?![!?])([^\s/<>"'=]+)(?![^\s/<>"'=])((?:[^<>"']|"[^"]*"|'[^']*')*)>|[^<]+/gsy;

const ENTITY: Readonly<Record<string, string>> = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
};

/** Text of XML with its references read; one that names no character stays as it is written. */
const readText = (text: string): string =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/gi, (whole, decimal, hex, name) => {
    if (name) return Object.hasOwn(ENTITY, name) ? (ENTITY[name] as string) : whole;
    const code = decimal ? Number(decimal) : Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/**
 * The text of the `<title>` that is a child of the SVG's root, "" without one: what the SVG says of
 * itself, its text alternative as an image. It is foreign text (D115), and a bounded line of it
 * (`oneLine`). The SVG is read as text and never parsed into nodes; only its first 65 536
 * characters are.
 */
export function svgTitle(svg: string): string {
  let title: string | undefined;
  /** How many elements are open, and the name a title has beside this root's (`svg:title`). */
  let depth = 0;
  let name = "";
  for (const [piece, cdata, close, tag, rest = ""] of svg.slice(0, SEARCHED).matchAll(PIECE)) {
    if (tag === undefined) {
      if (title !== undefined) title += cdata ?? (piece.startsWith("<") ? "" : readText(piece));
      continue;
    }
    if (close) depth--;
    else {
      if (depth === 0) {
        if (!/^(?:[^:]+:)?svg$/.test(tag)) break;
        name = `${tag.slice(0, -3)}title`;
      } else if (depth === 1 && tag === name) title = "";
      if (!rest.endsWith("/")) depth++;
    }
    // The root, or the first title in it, has ended.
    if (depth === 0 || (title !== undefined && depth === 1)) break;
  }
  return oneLine(title ?? "");
}

/** A tag from its name to its end, quoted values whole. */
const ROOT = /<svg(?:[^<>"']|"[^"]*"|'[^']*')*>/y;

/**
 * The width in CSS pixels of an SVG whose root gives no size but a `viewBox`, or a share of its place: the
 * `viewBox`'s, in which its texts have their written size. Nothing of one that gives a width or a height: the
 * browser tells it as the image's `naturalWidth`.
 */
export function svgWidth(svg: string): number | undefined {
  ROOT.lastIndex = Math.max(0, svg.slice(0, SEARCHED).search(/<svg[\s>]/));
  const root = ROOT.exec(svg)?.[0] ?? "";
  if (/\s(?:width|height)\s*=\s*["'][^"'%]*["']/.test(root)) return undefined;
  const width = Number(/\sviewBox\s*=\s*["']\s*(?:[^\s,"']+[\s,]+){2}([\d.]+)/.exec(root)?.[1]);
  return width > 0 ? width : undefined;
}
