// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from "vitest";
import { logLine, Refusals } from "./log.ts";

it("writes an event as one line that no terminal reads a command in", () => {
  // What a page may send as its origin: a control sequence's start, a delete, a line's end.
  const origin = "https://a.example/\u009b2J\u007f\u2028b";
  const line = logLine({ event: "refused", time: "t", code: 4403, reason: "origin", origin });
  expect(line).toMatch(/^[\x20-\x7e]+$/);
  expect(line).toContain("\\u009b2J\\u007f\\u2028b");
  expect(JSON.parse(line)).toMatchObject({ origin });
});

it("gives each reason 20 lines a minute, counts all, and says how many had no line", () => {
  const refusals = new Refusals();
  const lines = Array.from({ length: 50 }, () => refusals.add("rate", 1000));
  expect(lines.filter((line) => line !== undefined)).toHaveLength(20);
  // Another reason has its own.
  expect(refusals.add("origin", 1000)).toEqual({});
  expect(refusals.add("rate", 62_000)).toEqual({ unlogged: 30 });
  expect(refusals.add("rate", 62_000)).toEqual({});
  expect(refusals.counts).toEqual({ rate: 52, origin: 1 });
});
