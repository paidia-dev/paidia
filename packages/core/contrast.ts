/**
 * WCAG contrast of the tokens' colours (docs/plan.md D76, D83), as pure functions:
 * `tokens.test.ts` and `packages/themes` hold the default look and every preset to
 * 4.5:1 with them, and the theme builder shows the ratios live.
 */
import { FIXED_SHARE, MARK_SHARE, SELECTION_SHARE, TINT_SHARE } from "./tokens.ts";

export type Rgb = [number, number, number];

/** `#rrggbb` as channels 0 to 255. */
export const hex = (h: string): Rgb =>
  [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as Rgb;

/** Channels as `#rrggbb`. */
export const toHex = (c: Rgb): string =>
  `#${c
    .map((v) =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

/** `f` at opacity `a` over `b`: what `color-mix(in oklab, currentColor a%, transparent)` shows. */
export const over = (f: Rgb, b: Rgb, a: number): Rgb =>
  f.map((c, i) => c * a + (b[i] as number) * (1 - a)) as Rgb;

/** Relative luminance (WCAG 2). */
export function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The contrast ratio of two colours, 1 to 21. */
export function ratio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Every ground that coloured text of the editor lies on, on a page of `bg` and `fg`: the editor's
 * own first, the current line's, the fixed code's (D197), a marked line's, and a tint of each hue.
 * The fainter tints of the checked code (D95) and the linked code (D90) lie between the first and
 * the green's and the yellow's. No two tints lie under one text (`editor.css`).
 */
export function editorGrounds(bg: Rgb, fg: Rgb, hues: readonly Rgb[]): [Rgb, ...Rgb[]] {
  return tinted(over(fg, bg, 0.04), fg, hues);
}

/** `ground`, and what each tint of the editor makes of it. */
const tinted = (ground: Rgb, fg: Rgb, hues: readonly Rgb[]): [Rgb, ...Rgb[]] => [
  ground,
  over(fg, ground, 0.05),
  over(fg, ground, FIXED_SHARE),
  over(fg, ground, MARK_SHARE),
  ...hues.map((hue) => over(hue, ground, TINT_SHARE)),
];

/**
 * The grounds of selected text (`--pg-selection`): over the editor's own, and there under each tint,
 * as the editor draws the selection behind its lines.
 */
export const selectionGrounds = (bg: Rgb, fg: Rgb, accent: Rgb, hues: readonly Rgb[]): Rgb[] =>
  tinted(over(accent, over(fg, bg, 0.04), SELECTION_SHARE), fg, hues);

/**
 * A token's colour over `ground` on a page whose text is `fg`; undefined for what is not a
 * plain colour (`#rrggbb` or a `currentColor` mix over transparent).
 */
export function colour(value: string, fg: Rgb, ground: Rgb): Rgb | undefined {
  if (/^#[0-9a-f]{6}$/.test(value)) return hex(value);
  const mix = /^color-mix\(in oklab, currentColor (\d+)%, transparent\)$/.exec(value);
  return mix ? over(fg, ground, Number(mix[1]) / 100) : undefined;
}
