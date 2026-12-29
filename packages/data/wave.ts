// SPDX-License-Identifier: MIT OR Apache-2.0
/** How loud a sound is along its length (docs/plan.md D269). */
import type { Wav } from "../protocol/wav.ts";

/** The most frames that are looked at in a slice of a wave. */
const LOOKS = 256;
const GOLDEN = (Math.sqrt(5) - 1) / 2;

/**
 * How loud the sound is along its length, for a picture of it: the loudest sample of each of `slices` equal parts, over
 * all channels, as a share of the loudest of all. Silence is zeros. A sound of fewer frames has a part for each.
 *
 * Of a long part it looks at some frames alone, so that the longest file takes a few milliseconds. They lie off an even
 * step, each by another share of it: a steady tone whose wave fits into the step would else be met at one height
 * always, and drawn too low.
 */
export function waveOf(wav: Wav, slices: number): number[] {
  const count = Math.min(slices, wav.frames);
  const loudest = Array.from({ length: count }, (_, slice) => {
    const from = Math.floor((slice * wav.frames) / count);
    const frames = Math.floor(((slice + 1) * wav.frames) / count) - from;
    const looks = Math.min(frames, LOOKS);
    const step = frames / looks;
    let most = 0;
    for (let look = 0; look < looks; look++) {
      const off = step > 1 ? (look * look * GOLDEN) % 1 : 0;
      const frame = from + Math.floor((look + off) * step);
      for (let c = 0; c < wav.channels; c++) most = Math.max(most, Math.abs(wav.at(c, frame)));
    }
    return most;
  });
  const most = Math.max(...loudest);
  return most > 0 ? loudest.map((loud) => loud / most) : loudest;
}
