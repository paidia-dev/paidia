// SPDX-License-Identifier: MIT OR Apache-2.0
/** What of a sound's cues is heard when, and when a place of the document is (docs/plan.md D258). */
import type { SoundCue } from "../protocol/sound.ts";

/** The part of `SoundCue` that says when. */
type Timed = Pick<SoundCue, "startMs" | "endMs">;

/** When each cue ends: where it says, else as the next one begins that does not begin with it; the last with the sound. */
export function cueEnds(cues: readonly Timed[]): number[] {
  const ends: number[] = [];
  let next = Number.POSITIVE_INFINITY;
  for (let i = cues.length - 1; i >= 0; i--) {
    const { startMs, endMs } = cues[i] as Timed;
    const after = cues[i + 1];
    if (after && after.startMs > startMs) next = after.startMs;
    ends[i] = endMs ?? next;
  }
  return ends;
}

/**
 * Of the cues that `about` holds of, the one to go to from `at`: the next that begins after it, else the first.
 * So a press on a line that is heard three times goes to each in turn.
 */
export function nextCue<C extends Timed>(
  cues: readonly C[],
  at: number,
  about: (cue: C) => boolean,
): C | undefined {
  const found = cues.filter(about);
  return found.find(({ startMs }) => startMs > at) ?? found[0];
}
