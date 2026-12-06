// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, test } from "vitest";
import { stayingIndices } from "./dom.ts";

describe("stayingIndices", () => {
  test("keeps the longest run already in order and moves the rest", () => {
    // Old positions of the new order: 3 and 0..2 are in order as 0,1,2; 3 moved to the front.
    expect([...stayingIndices([3, 0, 1, 2])].sort()).toEqual([1, 2, 3]);
    // A new node (-1) never stays; the others keep their order.
    expect([...stayingIndices([0, -1, 1])].sort()).toEqual([0, 2]);
    // Reversed: one stays.
    expect(stayingIndices([2, 1, 0]).size).toBe(1);
    expect(stayingIndices([]).size).toBe(0);
  });
});
