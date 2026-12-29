// SPDX-License-Identifier: MIT OR Apache-2.0
/** A sound that a program made, as a WAV file and as the item that carries it (docs/protocol.md §5.3, docs/plan.md D258). */
import { type Item, MAX_SOUND_DATA_LENGTH, SOUND_KIND, type SoundCue } from "../protocol/public.ts";
import { SOUND_RATES } from "../protocol/sound.ts";
import { base64Of } from "./file.ts";

/**
 * Samples as a WAV file, of 16 bits each: `samples` of one channel, or a list of the left and the right one, each
 * sample from -1 to 1, and `rate` of them a second. For `soundItem`, and for `ctx.file`. Throws a `RangeError` for a
 * rate that no page plays: it is a whole number from 8,000 to 96,000.
 */
export function wavFile(
  samples: Float32Array | readonly [Float32Array, Float32Array],
  rate: number,
): Uint8Array<ArrayBuffer> {
  const [least, most] = SOUND_RATES;
  if (!Number.isInteger(rate) || rate < least || rate > most)
    throw new RangeError(
      `a sound has a whole number of samples a second, from ${least} to ${most}, and not ${rate}`,
    );
  const channels = samples instanceof Float32Array ? [samples] : samples;
  const frames = Math.min(...channels.map((channel) => channel.length));
  const block = channels.length * 2;
  const view = new DataView(new ArrayBuffer(44 + frames * block));
  const name = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i));
  };
  name(0, "RIFF");
  view.setUint32(4, 36 + frames * block, true);
  name(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels.length, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * block, true);
  view.setUint16(32, block, true);
  view.setUint16(34, 16, true);
  name(36, "data");
  view.setUint32(40, frames * block, true);
  channels.forEach((channel, c) => {
    for (let i = 0; i < frames; i++)
      view.setInt16(
        44 + i * block + c * 2,
        Math.round(Math.max(-1, Math.min(1, channel[i] as number)) * 0x7fff),
        true,
      );
  });
  return new Uint8Array(view.buffer);
}

/**
 * The item of a sound: a WAV file of at most 9 MiB (`MAX_SOUND_DATA_LENGTH`), what is heard in words, and its cues in
 * the order in which they begin. A page marks the `range` of the cue that is heard in the code, and shows the texts.
 * Throws a `RangeError` for a longer file.
 */
export function soundItem(wav: Uint8Array, alt: string, cues?: readonly SoundCue[]): Item {
  const most = (MAX_SOUND_DATA_LENGTH / 4) * 3;
  if (wav.length > most)
    throw new RangeError(
      `the sound has ${wav.length} bytes, and a page takes ${most}: send fewer samples a second, one channel, or a shorter sound`,
    );
  return { kind: SOUND_KIND, data: { base64: base64Of(wav), alt, ...(cues ? { cues } : {}) } };
}
