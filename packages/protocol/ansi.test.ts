// SPDX-License-Identifier: MIT OR Apache-2.0
import { expect, test } from "vitest";
import { openEscapeAt, sgrAt } from "./ansi.ts";

test("sgrAt gives the style in force at the end, from the default", () => {
  expect(sgrAt("a\u001b[1;31mb\u001b[44m")).toBe("\u001b[1;31;44m");
  expect(sgrAt("\u001b[91;105m")).toBe("\u001b[91;105m");
  expect(sgrAt("\u001b[31mred\u001b[0m")).toBe("");
});

test("openEscapeAt finds an escape the text ends inside, however long", () => {
  const link = `\u001b]8;;https://example.com/${"a".repeat(200)}`;
  expect(openEscapeAt(`ab${link}`)).toBe(2);
  expect(openEscapeAt(`ab${link}\u001b`)).toBe(2);
  expect(openEscapeAt("a\u001b[31\u001b")).toBe(5);
  expect(openEscapeAt(`ab${link}\u001b\\`)).toBe(-1);
  expect(openEscapeAt("a\u001b[3")).toBe(1);
  expect(openEscapeAt("a\u001b[31m")).toBe(-1);
  expect(openEscapeAt("a\u001bc")).toBe(-1);
});
