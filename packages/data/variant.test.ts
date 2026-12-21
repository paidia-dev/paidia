// SPDX-License-Identifier: MIT OR Apache-2.0
import { expect, test } from "vitest";
import { is } from "../protocol/schema.ts";
import { parseVariant, variantOption } from "./variant.ts";

test("an attribute's variant is a word, or indices in the manifest's order (D160)", () => {
  expect(["auto", " single ", "threads", "0", "0 2\n3"].map(parseVariant)).toEqual([
    "auto",
    "single",
    "threads",
    [0],
    [0, 2, 3],
  ]);
  for (const text of ["", "eval", "auto single", "1 0", "1 1", "-1", "1.5", "0x1", "0,1"])
    expect(parseVariant(text), text).toBeUndefined();
  // A list that names nothing is none either.
  expect(is(variantOption, [])).toBe(false);
});
