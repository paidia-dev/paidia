// SPDX-License-Identifier: MIT OR Apache-2.0
import { expect, test } from "vitest";
import { shareOf } from "./areas.ts";

test("an area is a share of what the picture shows, cut at its edges (D268)", () => {
  const view = [-10, 0, 100, 50] as const;
  expect(shareOf([-10, 0, 100, 50], view)).toEqual([0, 0, 1, 1]);
  expect(shareOf([15, 12.5, 50, 25], view)).toEqual([0.25, 0.25, 0.5, 0.5]);
  expect(shareOf([40, -1e308, 1e308, 1e308 + 1e308], view)).toEqual([0.5, 0, 0.5, 1]);
  for (const box of [
    [90, 0, 5, 5],
    [0, -9, 5, 9],
    [0, 0, 0, 5],
  ] as const)
    expect(shareOf(box, view)).toBeUndefined();
});
