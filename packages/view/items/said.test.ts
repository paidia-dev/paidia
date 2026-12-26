// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { saidIn } from "./said.ts";

describe("saidIn (D169)", () => {
  it("finds a message as words of its own, wherever it stands", () => {
    const said = saidIn("b: second\r\n  over two lines\r\na: first\nunnamed\n");
    expect(
      ["first", "second\n  over two lines", "first", " named", "name", "", "b"].map(said),
    ).toEqual([true, true, true, false, false, false, true]);
  });

  it("looks for each message once, and stops at a bound", () => {
    const stream = "a".repeat(400_000);
    const start = process.threadCpuUsage();
    const same = saidIn(stream);
    for (let i = 0; i < 10_000; i++) expect(same("a")).toBe(false);
    const others = saidIn(`${stream} last`);
    for (let i = 1; i <= 10_000; i++) others("a".repeat((i % 5000) + 1));
    expect(others("last")).toBe(false);
    // In microseconds of work, not of waiting for a busy machine.
    expect(process.threadCpuUsage(start).user).toBeLessThan(5_000_000);
  });

  it("stops in time whatever the messages are, and searches an honest stream whole", () => {
    const [a, start] = ["a".repeat(400_000), process.threadCpuUsage()];
    const rows: [stream: string, count: number, message: (i: number) => string][] = [
      [a, 250, (i) => `${"a".repeat(1050 + i)}b${"a".repeat(1050)}`],
      [a, 10, (i) => `${"a".repeat(40_000 + i)}b${"a".repeat(40_000)}`],
      ["ab".repeat(200_000), 200, (i) => `bb${"ab".repeat(2500 + i)}`],
    ];
    for (const [stream, count, message] of rows) {
      const said = saidIn(`first ${stream}`);
      expect(said("first")).toBe(true);
      for (let i = 0; i < count; i++) expect(said(message(i))).toBe(false);
    }
    // In microseconds of work, not of waiting for a busy machine.
    expect(process.threadCpuUsage(start).user).toBeLessThan(5_000_000);

    const warnings = Array.from(
      { length: 20_000 },
      (_, i) => `x is not used, and never was: name ${i}`,
    );
    const stream = warnings
      .map((text, i) => `main.c:${i}:1: warning: ${text} [-Wunused]\n`)
      .join("");
    const said = saidIn(stream);
    expect(warnings.every(said)).toBe(true);
  });
});
