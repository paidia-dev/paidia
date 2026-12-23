// SPDX-License-Identifier: MIT OR Apache-2.0
import { expect, test } from "vitest";
import { tabAfter } from "./tab-row.ts";

const press = (key: string, held: object = {}) => ({
  key,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...held,
});

test("the arrows go to the tab beside as it is drawn, round the ends; a modifier leaves the key to the browser", () => {
  const to = (key: string, at: number, rightToLeft = false) =>
    tabAfter(press(key), at, 3, rightToLeft);
  expect([to("ArrowRight", 0), to("ArrowRight", 2), to("ArrowLeft", 0)]).toEqual([1, 0, 2]);
  expect([to("ArrowLeft", 0, true), to("ArrowRight", 0, true)]).toEqual([1, 2]);
  expect([to("Home", 2, true), to("End", 0, true)]).toEqual([0, 2]);
  expect([to("ArrowDown", 0), to("a", 0)]).toEqual([undefined, undefined]);
  // Alt+Left is the browser's Back.
  expect(tabAfter(press("ArrowLeft", { altKey: true }), 1, 3, false)).toBeUndefined();
});
