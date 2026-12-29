// SPDX-License-Identifier: MIT OR Apache-2.0
import { expect, test } from "vitest";
import { checkItem, type Sound, type SoundTrack } from "../protocol/public.ts";
import { type SoundOptions, soundItem, wavFile } from "./sound.ts";

test("samples become a WAV file of 16 bits, left and right in turn, and an item that a page takes (D258)", () => {
  const right = Float32Array.of(1, Number.NaN, -3, 0, 0);
  const wav = wavFile([Float32Array.of(0, 0.5, -1), right], 22_050);
  const text = (from: number, to: number) => String.fromCharCode(...wav.subarray(from, to));
  expect([text(0, 4), text(8, 16), text(36, 40)]).toEqual(["RIFF", "WAVEfmt ", "data"]);
  // Its length, the format (PCM, two channels, the rate and its bytes a second, 4 bytes at a time, 16 bits), the samples' length.
  const view = new DataView(wav.buffer);
  const [u16, u32] = [
    (at: number) => view.getUint16(at, true),
    (at: number) => view.getUint32(at, true),
  ];
  expect([u32(4), u32(16), u16(20), u16(22), u32(24), u32(28), u16(32), u16(34), u32(40)]).toEqual([
    48, 16, 1, 2, 22_050, 88_200, 4, 16, 12,
  ]);
  const samples = [0, 1, 2, 3, 4, 5].map((i) => view.getInt16(44 + 2 * i, true));
  expect(samples).toEqual([0, 0x7fff, 0x4000, 0, -0x7fff, -0x7fff]);

  const one = wavFile(Float32Array.of(0, 1), 8000);
  expect(one.length).toBe(48);
  expect(typeof checkItem(soundItem(one, "Two samples", [{ startMs: 0, text: "a" }]))).toBe(
    "object",
  );
  expect(soundItem(one, "x").data).not.toHaveProperty("cues");
  // What no page takes is told where it is made.
  for (const rate of [7999, 96_001, 22_050.5, Number.NaN])
    expect(() => wavFile(right, rate)).toThrow(RangeError);
  const longest = new Uint8Array(9 * 1024 * 1024 + 1);
  expect(() => soundItem(longest, "x")).toThrow(RangeError);
  expect(soundItem(longest.subarray(1), "x").kind).toBe("audio/wav");
});

test("each track of a mix is as high as it is loud in it, over the whole sound (D269)", () => {
  type Tracks = NonNullable<SoundOptions["tracks"]>;
  const heights = (mix: Float32Array, tracks: Tracks) => {
    const item = soundItem(wavFile(mix, 8000), "A tune", { tracks });
    // A page takes them as they come, whatever the names are.
    expect(typeof checkItem(item)).toBe("object");
    return (item.data as Sound).tracks as SoundTrack[];
  };
  const long = Float32Array.from({ length: 2000 }, (_, i) => (i < 1000 ? 0.5 : -0.25));
  const [piano, bass, none] = heights(long, [
    { title: "Piano", samples: long },
    // Two ears, and shorter than the whole; a value over the loudest is cut, as in the file.
    {
      title: `${"b".repeat(99)}\u{1f3b8}`,
      samples: [Float32Array.of(0, 0.1), Float32Array.of(-3, Number.NaN)],
    },
    { title: "", samples: new Float32Array(0) },
  ]);
  expect(piano?.wave).toHaveLength(1000);
  expect([piano?.wave[0], piano?.wave[499], piano?.wave[500], piano?.wave[999]]).toEqual([
    0.5, 0.5, 0.25, 0.25,
  ]);
  expect(bass?.wave.slice(0, 3)).toEqual([1, 0, 0]);
  expect(bass?.title).toBe("b".repeat(99));
  expect(none).not.toHaveProperty("title");
  expect(none?.wave.every((height) => height === 0)).toBe(true);
  // The file says how long the sound is: a track that ends before it is silent then, and one that is longer is cut.
  const mix = new Float32Array(4);
  const ones = (length: number) => ({ samples: new Float32Array(length).fill(1) });
  expect(heights(mix, [ones(2), ones(8)]).map(({ wave }) => wave)).toEqual([
    [1, 1, 0, 0],
    [1, 1, 1, 1],
  ]);
  expect(heights(mix, Array(17).fill(ones(4)))).toHaveLength(16);
  // Beside the cues, as these alone.
  const cues = [{ startMs: 0 }];
  expect(soundItem(wavFile(mix, 8000), "x", { cues })).toEqual(
    soundItem(wavFile(mix, 8000), "x", cues),
  );
  // Of what no page plays there is no wave.
  expect(soundItem(new Uint8Array(1), "x", { tracks: [ones(1)] }).data).not.toHaveProperty(
    "tracks",
  );
});
