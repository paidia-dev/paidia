import { describe, expect, it } from "vitest";
import { fewer, SHAPES } from "./wave-shape.ts";

/** The outline of a sound's wave (docs/plan.md D269). */
describe("the shapes of a wave", () => {
  const heights = [0.2, 0.9, 0.9, 0.1, 0.4, 0.5, 1, 0.02, 0.3];

  /** The places of a path, its curves in twenty steps each: `[x, y]`. */
  function places(path: string): [number, number][] {
    const list: [number, number][] = [];
    let [x, y, from] = [0, 0, [0, 0]];
    for (const [, letter, rest = ""] of path.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
      const n = rest.trim().split(/\s+/).map(Number) as [number, number, ...number[]];
      const [x0, y0] = [x, y];
      if (letter === "M") [x, y] = n;
      else if (letter === "H") [x] = n;
      else if (letter === "h") x += n[0];
      else if (letter === "V") [y] = n;
      else if (letter === "v") y += n[0];
      else if (letter === "z") [x, y] = from as [number, number];
      else {
        const [x1, y1, x2, y2, x3, y3] = n as unknown as [
          number,
          number,
          number,
          number,
          number,
          number,
        ];
        const at = (t: number, a: number, b: number, c: number, d: number) =>
          (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d;
        for (let t = 0.05; t < 1; t += 0.05)
          list.push([at(t, x0, x1, x2, x3), at(t, y0, y1, y2, y3)]);
        [x, y] = [x3, y3];
      }
      if (letter === "M") from = [x, y];
      list.push([x, y]);
    }
    return list;
  }

  it.each(["smooth", "bars"] as const)(
    "%s: as high as the sound is loud in the middle of each slice, above and below alike",
    (name) => {
      const all = places(SHAPES[name](heights, 0.4));
      for (const [i, height] of heights.entries()) {
        const near = all.filter(([x]) => Math.abs(x - i - 0.5) <= (name === "bars" ? 0.4 : 0.001));
        const ys = near.map(([, y]) => y);
        expect(Math.min(...ys), `${i}`).toBeCloseTo(1 - height);
        expect(Math.max(...ys), `${i}`).toBeCloseTo(1 + height);
      }
      expect(Math.min(...all.map(([x]) => x))).toBeCloseTo(name === "bars" ? 0.2 : 0);
      expect(Math.max(...all.map(([x]) => x))).toBeCloseTo(name === "bars" ? 8.8 : 9);
    },
  );

  it("smooth: a curve stays between the heights of two neighbours, so it is never louder than the sound", () => {
    for (const [x, y] of places(SHAPES.smooth(heights))) {
      const at = Math.min(heights.length - 1, Math.max(0, x - 0.5));
      const two = [heights[Math.floor(at + 1e-9)], heights[Math.ceil(at - 1e-9)]] as [
        number,
        number,
      ];
      expect(Math.abs(y - 1)).toBeGreaterThanOrEqual(Math.min(...two) - 0.002);
      expect(Math.abs(y - 1)).toBeLessThanOrEqual(Math.max(...two) + 0.002);
    }
  });

  it("steps: one outline, flat over each slice", () => {
    expect(SHAPES.steps([0.5, 1])).toBe("M0 1V0.5h1V0h1V2h-1V1.5h-1z");
  });

  it("fewer heights keep each peak", () => {
    expect(fewer(heights, 4)).toEqual([0.9, 0.9, 0.5, 1]);
    expect(fewer(heights, 9)).toBe(heights);
  });

  it("each draws a single slice", () => {
    expect(SHAPES.smooth([0.5])).toBe("M0 0.5H0.5H1V1.5H0.5H0z");
    expect(SHAPES.bars([0.5], 0.4)).toBe("M0.2 0.5h0.6v1h-0.6z");
  });
});
