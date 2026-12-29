// SPDX-License-Identifier: MIT OR Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { evenClock } from "./even-clock.ts";

/** The clock by which the line of a sound glides (docs/plan.md D269). */
beforeEach(() => void vi.useFakeTimers({ toFake: ["performance"] }));
afterEach(() => void vi.useRealTimers());

/** What the clock says at each of so many frames, while the device's goes on by blocks of 47 ms, from 500. */
function frames(many: number, says = (ms: number) => 500 + Math.floor(ms / 47) * 47): number[] {
  const begun = performance.now();
  const clock = evenClock(() => says(performance.now() - begun));
  return Array.from({ length: many }, () => {
    const at = clock();
    vi.advanceTimersByTime(1000 / 60);
    return at;
  });
}

it("goes on evenly at each frame, and stays with a clock that goes in steps", () => {
  const seen = frames(1200);
  expect(seen[0]).toBe(500);
  const steps = seen.slice(1).map((at, i) => at - (seen[i] as number));
  expect(Math.min(...steps)).toBeGreaterThan(15);
  expect(Math.max(...steps)).toBeLessThan(18);
  for (const [i, at] of seen.entries())
    expect(Math.abs(at - 500 - (i * 1000) / 60)).toBeLessThan(47);
});

it("follows a device whose clock is not the page's, and stands where that one stands", () => {
  // A hundredth slow, and at rest after ten seconds.
  const seen = frames(1200, (ms) => Math.min(10_000, ms * 0.99));
  expect(seen[590]).toBeCloseTo((590 / 0.06) * 0.99, -2);
  for (const [i, at] of seen.slice(1).entries())
    expect(at).toBeGreaterThanOrEqual(seen[i] as number);
  expect(seen.at(-1)).toBe(seen.at(-100));
  expect(seen.at(-1)).toBeCloseTo(10_100, 0);
});
