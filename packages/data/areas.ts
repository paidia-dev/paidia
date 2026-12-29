// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Where the areas of a picture lie in it (docs/plan.md D268), for the page that draws them and the kit that
 * checks them.
 */

/** A left, a top, a width and a height. */
export type Box = readonly [x: number, y: number, width: number, height: number];

/**
 * The part of `box` that lies in the picture, which shows `view`: each number a share of the picture's width or
 * height. Nothing for a box outside it, or without a size.
 */
export function shareOf([x, y, width, height]: Box, view: Box): Box | undefined {
  const [left, top, across, down] = view;
  const cut = (at: number, from: number, length: number) =>
    Math.min(Math.max((at - from) / length, 0), 1);
  const from = [cut(x, left, across), cut(y, top, down)] as const;
  const to = [cut(x + width, left, across), cut(y + height, top, down)] as const;
  const share = [...from, to[0] - from[0], to[1] - from[1]] as const;
  return share[2] > 0 && share[3] > 0 ? share : undefined;
}
