// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The reader of a sound item's WAV file (docs/plan.md D258). The page makes numbers of the file itself and gives
 * the browser these alone: no decoder of the browser meets a stranger's bytes, a page needs no `media-src` for it,
 * and a file has as many samples as it has room for, so a small one never becomes a large one. What it does not
 * take, it names.
 */
import { SOUND_RATES } from "../protocol/sound.ts";

/** A WAV file that a page plays. */
export interface Wav {
  /** Samples a second, of each channel. */
  readonly rate: number;
  readonly channels: number;
  /** Samples of each channel. */
  readonly frames: number;
  readonly durationMs: number;
  /** One sample of a channel, both counted from 0, from -1 to 1. */
  at(channel: number, frame: number): number;
  /** Puts the samples of a channel, counted from 0, into `out`, each from -1 to 1. */
  read(channel: number, out: Float32Array): void;
}

/** The channels that a page plays: one for each ear. */
export const WAV_CHANNELS: number = 2;

/** How a sample is read, by the format's tag (1: whole numbers, 3: floating point) and its bits. */
const SAMPLE: Readonly<Record<string, (view: DataView, at: number) => number>> = {
  "1/8": (view, at) => (view.getUint8(at) - 128) / 128,
  "1/16": (view, at) => view.getInt16(at, true) / 0x8000,
  "1/24": (view, at) => ((view.getInt16(at + 1, true) << 8) | view.getUint8(at)) / 0x80_0000,
  "1/32": (view, at) => view.getInt32(at, true) / 0x8000_0000,
  "3/32": (view, at) => view.getFloat32(at, true),
  "3/64": (view, at) => view.getFloat64(at, true),
};

/** The tag of a format that is told further on in its chunk (`WAVE_FORMAT_EXTENSIBLE`). */
const EXTENSIBLE = 0xfffe;

/** The four letters of a name in the file, as the number that they are there. */
const named = (name: string): number =>
  [...name].reduce((number, letter) => number * 256 + letter.charCodeAt(0), 0);
const [RIFF, WAVE, FMT, DATA] = ["RIFF", "WAVE", "fmt ", "data"].map(named);

/** Louder than the loudest is the loudest, and what is no number is silence. */
const bounded = (sample: number): number =>
  sample >= -1 && sample <= 1 ? sample : sample > 1 ? 1 : sample < -1 ? -1 : 0;

/** The file as a page plays it, else why it plays none, as "it is …" goes on. */
export function readWav(bytes: Uint8Array): Wav | string {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (bytes.length < 12 || view.getUint32(0) !== RIFF || view.getUint32(8) !== WAVE)
    return "no WAV file";
  /** How the samples are: the bytes of one, and what reads it. */
  let format:
    | { rate: number; channels: number; width: number; read: (typeof SAMPLE)[string] }
    | undefined;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const body = at + 8;
    const name = view.getUint32(at);
    const size = view.getUint32(at + 4, true);
    if (name === FMT && size >= 16 && body + 16 <= bytes.length) {
      let tag = view.getUint16(body, true);
      if (tag === EXTENSIBLE && size >= 26 && body + 26 <= bytes.length)
        tag = view.getUint16(body + 24, true);
      const channels = view.getUint16(body + 2, true);
      const rate = view.getUint32(body + 4, true);
      const bits = view.getUint16(body + 14, true);
      const read = Object.hasOwn(SAMPLE, `${tag}/${bits}`) && SAMPLE[`${tag}/${bits}`];
      if (!read)
        return `in a format that is not played (${tag}, ${bits} bits): write PCM of 8, 16, 24 or 32 bits, or floating point of 32 or 64`;
      if (channels < 1 || channels > WAV_CHANNELS)
        return `of ${channels} channels: one or ${WAV_CHANNELS} are played`;
      const [least, most] = SOUND_RATES;
      if (rate < least || rate > most)
        return `of ${rate} samples a second: ${least} to ${most} are played`;
      const width = bits / 8;
      if (view.getUint16(body + 12, true) !== channels * width)
        return "damaged: its samples are not as long as it says";
      format = { rate, channels, width, read };
    } else if (name === DATA) {
      if (!format) return "damaged: its samples come before their format";
      const { rate, channels, width, read } = format;
      const block = channels * width;
      // A program that wrote it as it went may not have come back to put in the length.
      const frames = Math.floor(Math.min(size, bytes.length - body) / block);
      if (frames === 0) return "empty: it holds no sample";
      return {
        rate,
        channels,
        frames,
        durationMs: (frames / rate) * 1000,
        at: (channel, frame) => bounded(read(view, body + frame * block + channel * width)),
        read(channel, out) {
          const from = body + channel * width;
          for (let i = 0; i < frames; i++) out[i] = bounded(read(view, from + i * block));
        },
      };
    }
    // A chunk of an odd length has a byte more after it.
    at = body + size + (size % 2);
  }
  return "damaged: it holds no samples";
}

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
