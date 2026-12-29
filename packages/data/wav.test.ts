// SPDX-License-Identifier: MIT OR Apache-2.0
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SOUND_RATES } from "../protocol/sound.ts";
import { readWav, WAV_CHANNELS, type Wav, waveOf } from "./wav.ts";

const u16 = (n: number) => [n & 255, n >>> 8];
const u32 = (n: number) => [...u16(n & 0xffff), ...u16(n >>> 16)];
const chunk = (name: string, data: number[], size = data.length) => [
  ...Buffer.from(name),
  ...u32(size),
  ...data,
  ...(data.length % 2 ? [0] : []),
];
interface Format {
  tag?: number;
  channels?: number;
  rate?: number;
  bits?: number;
  block?: number;
}
const format = ({
  tag = 1,
  channels = 1,
  rate = 8000,
  bits = 16,
  block = (channels * bits) / 8,
}: Format) => [
  ...u16(tag),
  ...u16(channels),
  ...u32(rate),
  ...u32(rate * block),
  ...u16(block),
  ...u16(bits),
];
const riff = (...chunks: number[][]) =>
  Uint8Array.from([...Buffer.from("RIFF"), ...u32(0), ...Buffer.from("WAVE"), ...chunks.flat()]);
const wav = (fmt: Format, data: number[]) => riff(chunk("fmt ", format(fmt)), chunk("data", data));
const heard = (file: Wav | string) => {
  if (typeof file === "string") throw new Error(file);
  return Array.from({ length: file.channels }, (_, c) => {
    const out = new Float32Array(file.frames);
    file.read(c, out);
    return [...out];
  });
};
const float = (value: number, bits: 32 | 64) => {
  const bytes = Buffer.alloc(bits / 8);
  if (bits === 32) bytes.writeFloatLE(value);
  else bytes.writeDoubleLE(value);
  return [...bytes];
};

describe("the reader of a WAV file (D258)", () => {
  it.each<[string, Uint8Array, number[][]]>([
    ["8 bits, from 0", wav({ bits: 8 }, [128, 0, 192]), [[0, -1, 0.5]]],
    [
      "16 bits, left and right in turn",
      wav({ channels: 2 }, [...u16(0x4000), ...u16(0x8000)]),
      [[0.5], [-1]],
    ],
    ["24 bits", wav({ bits: 24 }, [0, 0, 0x40, 0, 0, 0xc0]), [[0.5, -0.5]]],
    ["32 bits", wav({ bits: 32 }, [0, 0, 0, 0x40]), [[0.5]]],
    ["floating point of 32 bits", wav({ tag: 3, bits: 32 }, float(0.25, 32)), [[0.25]]],
    [
      "floating point of 64 bits, with what is too loud and what is no number",
      wav(
        { tag: 3, bits: 64 },
        [0.25, 7, -7, Number.NaN, -1 / 0].flatMap((v) => float(v, 64)),
      ),
      [[0.25, 1, -1, 0, -1]],
    ],
    [
      "the format told further on, after a chunk of an odd length",
      riff(
        chunk("LIST", [1, 2, 3]),
        chunk("fmt ", [
          ...format({ tag: 0xfffe }),
          ...u16(22),
          ...u16(16),
          ...u32(4),
          ...u16(1),
          ...Array(14).fill(0),
        ]),
        chunk("data", u16(0x4000)),
      ),
      [[0.5]],
    ],
    [
      "a length that nobody put in, and half a sample at the end",
      riff(chunk("fmt ", format({ bits: 24 })), chunk("data", [0, 0, 0x40, 1], 0xffff_ffff)),
      [[0.5]],
    ],
  ])("reads %s", (_, file, samples) => {
    expect(heard(readWav(file))).toEqual(samples);
  });

  it("knows how long it is", () => {
    expect(
      readWav(wav({ rate: 16_000, channels: 2, bits: 8 }, Array(16_000).fill(0))),
    ).toMatchObject({
      frames: 8000,
      durationMs: 500,
    });
  });

  it.each<[string, Uint8Array, RegExp]>([
    ["another file", Uint8Array.from(Buffer.from("OggS")), /^no WAV file$/],
    [
      "a format of its own",
      wav({ tag: 2, bits: 4, block: 1 }, [0]),
      /^in a format .*\(2, 4 bits\)/,
    ],
    ["bits that no format has", wav({ tag: 3, bits: 16 }, [0, 0]), /\(3, 16 bits\)/],
    ["no channel", wav({ channels: 0 }, [0, 0]), /^of 0 channels/],
    ["six channels", wav({ channels: 6 }, Array(12).fill(0)), /^of 6 channels/],
    ["a rate too low", wav({ rate: 4000 }, [0, 0]), /^of 4000 samples a second: 8000 to 96000/],
    ["a rate too high", wav({ rate: 192_000 }, [0, 0]), /^of 192000 samples/],
    ["samples of another length", wav({ block: 1 }, [0, 0]), /^damaged/],
    ["no format", riff(chunk("data", [0, 0]), chunk("fmt ", format({}))), /before their format/],
    ["no samples", riff(chunk("fmt ", format({}))), /it holds no samples/],
    ["less than a sample", wav({}, [0]), /^empty/],
  ])("says why it takes none of %s", (_, file, why) => {
    expect(readWav(file)).toMatch(why);
  });

  it("takes whatever bytes without failing, and never makes more samples than there are bytes", async () => {
    const whole = [
      wav(
        {},
        Array.from({ length: 64 }, (_, i) => i),
      ),
      wav({ tag: 3, bits: 64, channels: 2 }, Array(64).fill(255)),
      wav({ bits: 8, channels: 2 }, Array(64).fill(7)),
    ];
    const damage = fc.array(fc.tuple(fc.nat(60), fc.nat(255)), { maxLength: 6 });
    await fc.assert(
      fc.property(fc.constantFrom(...whole), damage, fc.nat(108), (file, spots, length) => {
        const bytes = file.slice(0, length);
        for (const [at, byte] of spots) if (at < bytes.length) bytes[at] = byte;
        const read = readWav(bytes);
        if (typeof read === "string") return read.length > 0;
        const all = heard(read).flat();
        return (
          all.length <= bytes.length &&
          read.channels <= WAV_CHANNELS &&
          read.rate >= SOUND_RATES[0] &&
          read.rate <= SOUND_RATES[1] &&
          all.every((sample) => sample >= -1 && sample <= 1)
        );
      }),
      { numRuns: 2000 },
    );
  });
});

describe("the wave of a sound (D269)", () => {
  const waveIn = (file: Wav | string, slices: number) => {
    if (typeof file === "string") throw new Error(file);
    return waveOf(file, slices);
  };

  it.each<[string, Uint8Array, number[]]>([
    [
      "the loudest sample of each slice",
      wav({ bits: 8 }, [128, 0, 160, 192, 128, 128]),
      [1, 0.5, 0],
    ],
    ["the louder channel", wav({ bits: 8, channels: 2 }, [64, 128, 128, 0, 128, 128]), [0.5, 1, 0]],
    ["a quiet sound as high as a loud one", wav({ bits: 8 }, [128, 130, 129]), [0, 1, 0.5]],
    ["silence as none", wav({ bits: 8 }, [128, 128, 128, 128]), [0, 0, 0]],
    ["a slice for each sample, where there are fewer", wav({ bits: 8 }, [0, 192]), [1, 0.5]],
  ])("shows %s", (_, file, shares) => {
    expect(waveIn(readWav(file), 3)).toEqual(shares);
  });

  it("finds how loud a long sound is by few of its samples, whatever tone it holds", () => {
    // 98 seconds. The first period fits into the even step between two looks, as do its fractions.
    const [frames, slices] = [4_704_000, 240];
    const step = frames / slices / 256;
    for (const period of [step, step / 2, step / 7, 1000, 44.72, 23.69]) {
      let reads = 0;
      const tone: Wav = {
        rate: 48_000,
        channels: 1,
        frames,
        durationMs: 98_000,
        at: (_, frame) => {
          reads++;
          // Louder for one moment at the start, against which the rest is held.
          return frame === 0 ? 1 : 0.5 * Math.sin((2 * Math.PI * frame) / period);
        },
        read: () => {},
      };
      const [first, ...rest] = waveOf(tone, slices);
      expect(first).toBe(1);
      expect(Math.min(...rest)).toBeGreaterThan(0.49);
      expect(reads).toBeLessThanOrEqual(slices * 256);
    }
  });
});
