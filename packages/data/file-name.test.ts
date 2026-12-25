// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { fileName } from "./file-name.ts";

describe("fileName (D194)", () => {
  it.each([
    ["report 2.csv", "report 2.csv"],
    ["../../etc/passwd", "passwd"],
    ["C:\\Users\\me\\notes.txt", "notes.txt"],
    ["out/", "out"],
    [".bashrc", "bashrc"],
    ["run.exe. .", "run.exe"],
    ["a\u0000b\nc\u0085.txt", "abc.txt"],
    // Reads "annexe.txt" with the override, and runs.
    ["ann\u202etxt.exe", "anntxt.exe"],
    ["a\u2066b\u2069\u200b\ufeff.txt", "ab.txt"],
    ["half \ud800.txt", "half .txt"],
    ["notes.txt:hidden.exe", "notes.txt_hidden.exe"],
    ["CON", "_CON"],
    ["com1.tar.gz", "_com1.tar.gz"],
    ["LPT\u00b2.txt", "_LPT\u00b2.txt"],
    ["aux .txt", "_aux .txt"],
    ["console.log", "console.log"],
    ["Desktop.ini", "_Desktop.ini"],
    // What a name of another script needs stays.
    [
      "\u0646\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645.txt",
      "\u0646\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645.txt",
    ],
    ["", "file"],
    ["..", "file"],
    ["\u202e", "file"],
    ["???", "___"],
  ])("%j is %j", (given, name) => {
    expect(fileName(given)).toBe(name);
    // Cleaned once is clean.
    expect(fileName(name)).toBe(name);
  });

  it("cuts a long name before its ending, between two characters", () => {
    expect(fileName(`${"a".repeat(300)}.csv`)).toBe(`${"a".repeat(76)}.csv`);
    expect([...fileName("\u{1f600}".repeat(200))]).toHaveLength(80);
    expect(fileName(`${"a".repeat(75)} ${"b".repeat(80)}.csv`)).toBe(`${"a".repeat(75)}.csv`);
  });

  it("takes time in proportion to the length", () => {
    const start = performance.now();
    expect(fileName(`a${".".repeat(300_000)}b`)).toHaveLength(80);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
