// SPDX-License-Identifier: MIT OR Apache-2.0
import { expect, test } from "vitest";
import { checkItem } from "../protocol/public.ts";
import { soundItem, wavFile } from "./sound.ts";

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
