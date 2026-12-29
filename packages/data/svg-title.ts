// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What an `image/svg+xml` item says of itself: its words, the image's text alternative (docs/plan.md
 * D185), and its size (D236), which its place has before the browser has read it, with the units that its
 * areas are given in (D268).
 */
import type { Box } from "./areas.ts";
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

/** In a root whose drawing does not stand in the middle of a box of other proportions, as large as fits. */
const MOVED = /\spreserveAspectRatio\s*=\s*["'](?!\s*xMidYMid(?:\s+meet)?\s*["'])/;

/** What an SVG's root says of its size. */
export interface SvgSize {
  /** Its width in CSS pixels; none of one that gives no size, or a share of its place: it is as wide as that. */
  readonly width?: number;
  /** The width and height it is drawn in, whose proportions it keeps. */
  readonly box: readonly [width: number, height: number];
  /** What it shows, in the units it is drawn in: the `viewBox`, or its size. None where its root moves the drawing. */
  readonly view?: Box;
}

/** CSS pixels in each unit; a length without one is in pixels, and an `em` is of the SVG's own text. */
const UNITS: Readonly<Record<string, number>> = {
  "": 1,
  px: 1,
  pt: 4 / 3,
  pc: 16,
  em: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
};

/**
 * The size of an SVG by its root's `width`, `height` and `viewBox`, as a browser reads it for an image; nothing where they
 * do not say its proportions. In the `viewBox` its texts have their written size.
 */
export function svgSize(svg: string): SvgSize | undefined {
  ROOT.lastIndex = Math.max(0, svg.slice(0, SEARCHED).search(/<svg[\s>]/));
  const root = ROOT.exec(svg)?.[0] ?? "";
  const length = (name: string): number | undefined => {
    const [, value, unit = ""] =
      new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)([a-z]*)\\s*["']`).exec(root) ?? [];
    const pixels = Number(value) * (UNITS[unit] ?? Number.NaN);
    return pixels > 0 && Number.isFinite(pixels) ? pixels : undefined;
  };
  const [x = 0, y = 0, across = 0, down = 0, ...more] = (
    /\sviewBox\s*=\s*["']([^"']*)["']/.exec(root)?.[1] ?? ""
  )
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const drawn = across > 0 && down > 0 && Number.isFinite(x + y + across + down) && !more.length;
  const wide = length("width");
  const high = length("height");
  if (wide && high) {
    const size = { width: wide, box: [wide, high] } as const;
    if (!drawn) return { ...size, view: [0, 0, wide, high] };
    const alike = Math.abs((wide * down) / (high * across) - 1) < 0.01;
    return alike || !MOVED.test(root) ? { ...size, view: [x, y, across, down] } : size;
  }
  if (!drawn) return undefined;
  const size = { box: [across, down], view: [x, y, across, down] } as const;
  const width = wide ?? (high && (high * across) / down);
  return width ? { width, ...size } : size;
}
