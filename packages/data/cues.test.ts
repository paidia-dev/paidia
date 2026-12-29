// SPDX-License-Identifier: MIT OR Apache-2.0
import { expect, test } from "vitest";
import { cueEnds, nextCue } from "./cues.ts";

test("a cue ends where it says, else as the next one begins; two that begin together end together (D258)", () => {
  const end = Number.POSITIVE_INFINITY;
  expect(cueEnds([{ startMs: 0 }, { startMs: 5 }, { startMs: 5 }, { startMs: 9 }])).toEqual([
    5,
    9,
    9,
    end,
  ]);
  expect(
    cueEnds([
      { startMs: 0, endMs: 8 },
      { startMs: 5, endMs: 6 },
    ]),
  ).toEqual([8, 6]);
  expect(cueEnds([])).toEqual([]);
});

test("a press on what is heard several times goes to each in turn, and from the last to the first (D258)", () => {
  const cues = [0, 10, 20, 30].map((startMs) => ({ startMs, line: startMs % 20 }));
  const line = (n: number) => (cue: { line: number }) => cue.line === n;
  expect([-1, 0, 25, 30].map((at) => nextCue(cues, at, line(10))?.startMs)).toEqual([
    10, 10, 30, 10,
  ]);
  expect(nextCue(cues, 0, line(7))).toBeUndefined();
});
