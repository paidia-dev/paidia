// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The outline of a sound's wave (docs/plan.md D269), as the path of an SVG: `heights` from 0 to 1, each a unit wide,
 * around the middle at 1, as high above it as below. The shapes are the words of the token `wave-shape`.
 */

/** A number of a path: a thousandth is less than a tenth of a pixel at any size a wave has. */
const n = (value: number): number => Number(value.toFixed(3));

/** The outline of flat tops, each `1 - gap` wide in the middle of its unit; without a gap they are one. */
function flat(heights: readonly number[], gap: number): string {
  const wide = 1 - gap;
  if (gap > 0)
    return heights
      .map((h, i) => `M${n(i + gap / 2)} ${n(1 - h)}h${n(wide)}v${n(2 * h)}h${n(-wide)}z`)
      .join("");
  const above = heights.map((h) => `V${n(1 - h)}h1`);
  const below = heights.map((h) => `V${n(1 + h)}h-1`).reverse();
  return `M0 1${above.join("")}${below.join("")}z`;
}

/**
 * How steep the curve is at each height (Steffen's monotone cubic, for even steps): flat at a peak and in a valley, and
 * nowhere so steep that it leaves the span between two neighbours.
 */
function slopes(heights: readonly number[]): number[] {
  return heights.map((h, i) => {
    const before = h - (heights[i - 1] ?? h);
    const after = (heights[i + 1] ?? h) - h;
    if (before * after <= 0) return 0;
    const least = Math.min(Math.abs(before), Math.abs(after));
    return Math.sign(after) * Math.min(2 * least, Math.abs(before + after) / 2);
  });
}

/** The outline of a curve through the middle of each height. */
function smooth(heights: readonly number[]): string {
  const steep = slopes(heights);
  /** The curve from the height at `i` to the one at `to`, its neighbour; `side` is -1 above the middle, 1 below it. */
  const go = (i: number, to: number, side: number) => {
    const third = (to - i) / 3;
    const y = (at: number, by: number) =>
      n(1 + side * ((heights[at] ?? 0) + (steep[at] ?? 0) * by));
    return `C${n(i + 0.5 + third)} ${y(i, third)} ${n(to + 0.5 - third)} ${y(to, -third)} ${n(to + 0.5)} ${y(to, 0)}`;
  };
  const last = heights.length - 1;
  const steps = Array.from({ length: Math.max(0, last) }, (_, i) => i);
  const first = heights[0] ?? 0;
  const end = heights[last] ?? 0;
  return [
    `M0 ${n(1 - first)}H0.5`,
    ...steps.map((i) => go(i, i + 1, -1)),
    `H${last + 1}V${n(1 + end)}H${n(last + 0.5)}`,
    ...steps.map((i) => go(last - i, last - i - 1, 1)),
    "H0z",
  ].join("");
}

/** `heights` in at most `count`: the greatest of each part, so that no peak is lost. */
export function fewer(heights: readonly number[], count: number): readonly number[] {
  const { length } = heights;
  if (length <= count) return heights;
  const start = (part: number) => Math.floor((part * length) / count);
  return Array.from({ length: count }, (_, i) =>
    Math.max(...heights.slice(start(i), start(i + 1))),
  );
}

/** The shapes by their words; `gap` is the share of a unit between two bars. */
export const SHAPES = {
  smooth,
  steps: (heights) => flat(heights, 0),
  bars: flat,
} as const satisfies Record<string, (heights: readonly number[], gap: number) => string>;
