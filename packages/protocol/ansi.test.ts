// SPDX-License-Identifier: MIT OR Apache-2.0
import { expect, test } from "vitest";
import { openEscapeAt, parseAnsi, sgrAt } from "./ansi.ts";

test("sgrAt gives the style in force at the end, from the default", () => {
  expect(sgrAt("a\u001b[1;31mb\u001b[44m")).toBe("\u001b[1;31;44m");
  expect(sgrAt("\u001b[91;105m")).toBe("\u001b[91;105m");
  expect(sgrAt("\u001b[31mred\u001b[0m")).toBe("");
});

test("openEscapeAt finds an escape the text ends inside", () => {
  const link = `\u001b]8;;https://example.com/${"a".repeat(200)}`;
  expect(openEscapeAt(`ab${link}`)).toBe(2);
  expect(openEscapeAt(`ab${link}\u001b`)).toBe(2);
  expect(openEscapeAt("a\u001b[31\u001b")).toBe(5);
  expect(openEscapeAt(`ab${link}\u001b\\`)).toBe(-1);
  expect(openEscapeAt("a\u001b[3")).toBe(1);
  expect(openEscapeAt("a\u001b[31m")).toBe(-1);
  expect(openEscapeAt("a\u001bc")).toBe(-1);
  for (const begun of ["[4:3", "[>4", "[2 ", "(", "P1;2q", "_x\u001b"])
    expect(openEscapeAt(`a\u001b${begun}`), begun).toBe(1);
});

test("a sequence that is no style is removed, in each form of ECMA-48", () => {
  const forms = [
    "(B",
    "7",
    "c",
    "[3~",
    "[>4;1m",
    "[4 m",
    "[2 q",
    "]0;title\u0007",
    "P1;2qdata\u001b\\",
  ];
  for (const form of forms)
    expect(parseAnsi(`a\u001b${form}b`), form).toEqual([{ text: "ab", classes: "" }]);
});

test("a parameter with a colon is whole in itself: a kind of underline, or a colour", () => {
  const styles = (params: string) => parseAnsi(`\u001b[${params}mx`)[0]?.classes;
  expect(styles("4:3")).toBe("pg-ansi-underline");
  expect(styles("4;4:0")).toBe("");
  expect(styles("38:5:1")).toBe("pg-ansi-fg-1");
  expect(styles("38:9:1")).toBe("");
  expect(styles("48:2::1:4:7;1")).toBe("pg-ansi-bg-0 pg-ansi-bold");
  // With semicolons the colour's numbers follow it, an underline's too.
  expect(styles("4:3;58;2;255;0;1;3")).toBe("pg-ansi-italic pg-ansi-underline");
  expect(styles("58;5;1")).toBe("");
});

test("an escape that does not end within 4096 characters is text, and holds nothing back", () => {
  for (const [start, end] of [
    ["\u001b]0;", "\u0007"],
    ["\u001b[0;", "m"],
  ] as const) {
    const longest = start.padEnd(2 + 4096, "1");
    expect(openEscapeAt(`ab${longest}`)).toBe(2);
    expect(parseAnsi(`ab${longest}${end}cd`)).toEqual([{ text: "abcd", classes: "" }]);
    const endless = `ab${longest}1`;
    expect(openEscapeAt(endless)).toBe(-1);
    // Also once its end comes: a text drawn as it grew reads as one drawn whole.
    expect(parseAnsi(`${endless}${end}`)).toEqual([{ text: `${endless}${end}`, classes: "" }]);
  }
});
