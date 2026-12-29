// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A sound (docs/protocol.md §5.3, docs/plan.md D258): a WAV file, what is heard in words, and its cues, which
 * say what of the document sounds when, and what is said there. Its tracks (D269) say how loud each of the voices is
 * that the file has mixed: no page can hear that out of it.
 */
import { base64File } from "./base64-file.ts";
import { range } from "./range.ts";
import { array, type Infer, number, object, optional, refine, string } from "./schema.ts";

/** The longest `base64` of a sound item, in characters: as an image's, 9 MiB of file. */
export const MAX_SOUND_DATA_LENGTH: number = 12 * 1024 * 1024;

/** The most cues of one sound. */
export const MAX_SOUND_CUES: number = 10_000;

/** The longest text of a cue, in UTF-16 code units. */
export const MAX_CUE_TEXT_LENGTH: number = 1000;

/** The least and the most samples a second of a file that a page plays: what the Web Audio API asks of every browser. */
export const SOUND_RATES: readonly [least: number, most: number] = Object.freeze([8000, 96_000]);

/** The most tracks of a sound, the heights of one, and the length of its name, in UTF-16 code units. */
export const MAX_SOUND_TRACKS: number = 16;
export const MAX_TRACK_HEIGHTS: number = 1000;
export const MAX_TRACK_TITLE_LENGTH: number = 100;

const time = () => number({ minimum: 0 });

const cue = object({
  /** When it begins, from the start of the sound. */
  startMs: time(),
  /** When it ends; without it, as the next cue begins, and the last one with the sound. */
  endMs: optional(time()),
  /** The part of the document that is heard then. */
  range: optional(range),
  /** What is said or sung. The texts of all cues, one after the other as they are, are the transcript. */
  text: optional(string({ maxLength: MAX_CUE_TEXT_LENGTH })),
});
export type SoundCue = Infer<typeof cue>;

const track = object({
  /** Its name, if it has one, in the document's language: an instrument, who speaks, the left ear. */
  title: optional(string({ minLength: 1, maxLength: MAX_TRACK_TITLE_LENGTH })),
  /** How loud it is along the whole sound, at even steps: shares of the loudest place of all tracks, from 0 to 1. */
  wave: array(number({ minimum: 0, maximum: 1 }), { maxItems: MAX_TRACK_HEIGHTS }),
});
export type SoundTrack = Infer<typeof track>;

/** The sound kind's data. */
export const sound = refine(
  object({
    // The signature in base64: "RIFF", any size, "WAVE".
    base64: base64File(
      MAX_SOUND_DATA_LENGTH,
      "WAV",
      "UklGR[g-v][A-Za-z0-9+/]{4}[BFJNRVZdhlptx159]XQVZF",
    ),
    /** What is heard, in words: shown above the sound, and what stands for it where nothing plays it. */
    alt: string({ minLength: 1 }),
    /** In the order in which they begin; one with an `endMs` may last into the next. */
    cues: optional(array(cue, { maxItems: MAX_SOUND_CUES })),
    /** What the file has mixed, for a page that draws the wave of each (`view` of a part, D269). */
    tracks: optional(array(track, { maxItems: MAX_SOUND_TRACKS })),
  }),
  ({ cues = [] }) => {
    for (const [i, { startMs, endMs }] of cues.entries()) {
      if (endMs !== undefined && endMs < startMs) return `cue ${i + 1} ends before it begins`;
      if (startMs < (cues[i - 1]?.startMs ?? 0))
        return `cue ${i + 1} begins before the one above it`;
    }
    return undefined;
  },
);
export type Sound = Infer<typeof sound>;

/** The sound kind. */
export const SOUND_KIND = "audio/wav";

/** What is said in a sound: the texts of its cues, one after the other. */
export const transcriptOf = ({ cues }: Sound): string =>
  (cues ?? []).map(({ text }) => text ?? "").join("");
