import { describe, expect, it } from "vitest";
import { heightGate } from "./render-host.ts";

/** Tells `heights`, one every 16 ms from `at`, at a width; the last height set, or none. */
function tell(gate: ReturnType<typeof heightGate>, at: number, heights: number[], width = 600) {
  let set: number | undefined;
  heights.forEach((value, i) => {
    set = gate.next(value, at + i * 16, width) ?? set;
  });
  return set;
}
const slide = (from: number, to: number, steps: number) =>
  Array.from({ length: steps }, (_, i) => Math.round(from + ((to - from) * (i + 1)) / steps));

describe("what a frame does with the heights of its document (D202)", () => {
  it("keeps the larger height of a document that changes it with every frame for good", () => {
    const gate = heightGate();
    // 600 - the window's height, which the frame's height makes: it goes up and down for ever.
    const seen = Array.from({ length: 600 }, (_, i) => (i % 2 ? 300 : 500));
    expect(tell(gate, 0, seen)).toBe(500);
    // From the sixth second on, a smaller height is not taken.
    expect(gate.next(100, 700 * 16, 600)).toBeUndefined();
    expect(gate.next(900, 701 * 16, 600)).toBe(900);
  });

  it("does not add up an accordion that slides open and shut, minutes apart", () => {
    const gate = heightGate();
    let last: number | undefined;
    for (let n = 0; n < 8; n++) {
      const at = n * 60_000;
      tell(gate, at, slide(100, 400, 40));
      last = tell(gate, at + 5000, slide(400, 100, 40));
    }
    expect(last).toBe(100);
  });

  it("starts again when the reader changes the width, and when the output is drawn anew", () => {
    const gate = heightGate();
    tell(
      gate,
      0,
      Array.from({ length: 600 }, (_, i) => (i % 2 ? 300 : 500)),
    );
    expect(gate.next(100, 10_000, 600)).toBeUndefined();
    expect(gate.next(100, 10_016, 580)).toBe(100);
    tell(
      gate,
      20_000,
      Array.from({ length: 600 }, (_, i) => (i % 2 ? 300 : 500)),
      580,
    );
    expect(gate.next(50, 40_000, 580)).toBeUndefined();
    gate.reset();
    expect(gate.next(50, 40_016, 580)).toBe(50);
  });
});
