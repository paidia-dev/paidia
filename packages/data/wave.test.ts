// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import type { Wav } from "../protocol/wav.ts";
import { waveOf } from "./wave.ts";

describe("the wave of a sound (D269)", () => {
  /** A sound of these samples, a list for each channel. */
  const sound = (...channels: number[][]): Wav => {
    const frames = channels[0]?.length ?? 0;
    return {
      rate: 8000,
      channels: channels.length,
      frames,
      durationMs: frames / 8,
      at: (channel, frame) => channels[channel]?.[frame] ?? 0,
      read: () => {},
    };
  };

  it.each<[string, Wav, number[]]>([
    ["the loudest sample of each slice", sound([0, -1, 0.25, 0.5, 0, 0]), [1, 0.5, 0]],
    ["the louder channel", sound([-0.5, 0, 0], [0, -1, 0]), [0.5, 1, 0]],
    ["a quiet sound as high as a loud one", sound([0, 0.02, 0.01]), [0, 1, 0.5]],
    ["silence as none", sound([0, 0, 0, 0]), [0, 0, 0]],
    ["a slice for each sample, where there are fewer", sound([-1, 0.5]), [1, 0.5]],
  ])("shows %s", (_, file, shares) => {
    expect(waveOf(file, 3)).toEqual(shares);
  });

  it("finds how loud a long sound is by few of its samples, whatever tone it holds", () => {
    // 98 seconds. The first period fits into the even step between two looks, as do its fractions.
    const [frames, slices] = [4_704_000, 240];
    const step = frames / slices / 256;
    for (const period of [step, step / 2, step / 7, 1000, 44.72, 23.69]) {
      let reads = 0;
      const tone: Wav = {
        ...sound([]),
        frames,
        at: (_, frame) => {
          reads++;
          // Louder for one moment at the start, against which the rest is held.
          return frame === 0 ? 1 : 0.5 * Math.sin((2 * Math.PI * frame) / period);
        },
      };
      const [first, ...rest] = waveOf(tone, slices);
      expect(first).toBe(1);
      expect(Math.min(...rest)).toBeGreaterThan(0.49);
      expect(reads).toBeLessThanOrEqual(slices * 256);
    }
  });
});
