// SPDX-License-Identifier: MIT OR Apache-2.0
import { expect, test } from "vitest";
import { severityWord } from "./severity.ts";

test("a severity's word stands before each message but one that begins with it (D185)", () => {
  for (const [word, message, before] of [
    ["Warning:", "Warning 8: not every case", false],
    ["Error:", "error: x", false],
    ["Error:", "Error", false],
    ["Avertissement :", "Avertissement : x", false],
    ["错误：", "错误：x", false],
    ["Warning:", "x", true],
    ["Warning:", "", true],
    ["Error:", "Errors in a loop", true],
    // A word of another severity, or of another language than the page's.
    ["Error:", "Warning: x", true],
    ["Warnung:", "Warning 8: x", true],
    ["错误：", "错误的类型", true],
  ] as const)
    expect(severityWord(word, message), `${word} ${message}`).toBe(before ? word : "");
});
