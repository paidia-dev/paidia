// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Plays a sound (docs/plan.md D258) through the Web Audio API, which takes the samples themselves: nothing is
 * fetched, so a page's policy needs no `media-src` for it.
 *
 * - It begins with a press of the reader's and nothing else, and one sound plays on a page: another's Play
 *   pauses it.
 * - The place is what the reader hears now: the clock of the samples, less the time they take to the ear. A picture is
 *   drawn for each frame of the screen, by a clock that goes evenly from one to the next (`even-clock.ts`).
 * - A browser without a way to sound (no device) starts no clock. The place then goes on by the page's own, as a
 *   media element's does, so that the words can still be followed.
 */
import type { Wav } from "../../protocol/wav.ts";
import { isReaderPress } from "../../kernel/index.ts";
import { evenClock } from "./even-clock.ts";

export interface SoundPlayer {
  readonly playing: boolean;
  /** Where the sound is, in milliseconds. */
  readonly atMs: number;
  /**
   * Plays from where it is, and from its start at its end, if `by` is a press of the reader's. Throws, and plays
   * nothing, where the browser has no room for the samples.
   */
  play(by: Event): void;
  pause(): void;
  /** Goes to a place, and plays on from there if it plays. */
  seek(toMs: number): void;
}

/** The sound that plays on this page. */
let playing: { pause(): void } | undefined;

/** How long a browser may take to sound: Firefox takes up to a second for the first one. */
const STARTS_WITHIN_MS = 3000;

/**
 * An iPhone's silent switch silences the Web Audio API, and no media element. What the reader asked to hear
 * is of the second sort: Safari has a name for that.
 */
const session = (): { type: string } | undefined =>
  (navigator as Navigator & { audioSession?: { type: string } }).audioSession;

/**
 * The player of `wav`. `moved` is called as the place moves, and with `settled` where it plays no more or has gone
 * somewhere else; `shown` says whether the reader can still see its controls.
 */
export function soundPlayer(
  wav: Wav,
  moved: (settled: boolean) => void,
  shown: () => boolean,
): SoundPlayer {
  let at = 0;
  let buffer: AudioBuffer | undefined;
  let context: AudioContext | undefined;
  let source: AudioBufferSourceNode | undefined;
  /** The place now; undefined while it stands. */
  let clock: (() => number) | undefined;
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let before: string | undefined;

  const place = () => Math.min(wav.durationMs, Math.max(at, clock?.() ?? at));
  const me = { pause: () => stand(place()) };

  /** The samples, written where the browser holds them: a long sound has no room to stand there twice. */
  function samples(): AudioBuffer {
    const { frames: length, channels: numberOfChannels, rate: sampleRate } = wav;
    const made = new AudioBuffer({ length, numberOfChannels, sampleRate });
    for (let c = 0; c < numberOfChannels; c++) wav.read(c, made.getChannelData(c));
    return made;
  }

  /** Plays the rest from `at`. */
  function sound(): void {
    clearTimeout(timer);
    const from = at;
    if (!context) {
      const begun = performance.now();
      clock = () => from + performance.now() - begun;
      timer = setTimeout(() => stand(wav.durationMs), wav.durationMs - from);
      return;
    }
    const its = context;
    const late = () => its.outputLatency || 0;
    if (source) source.onended = null;
    source?.stop();
    source = new AudioBufferSourceNode(its, { buffer: buffer ?? null });
    source.connect(its.destination);
    source.start(0, from / 1000);
    const begun = its.currentTime;
    const even = evenClock(() => from + (its.currentTime - begun - late()) * 1000);
    clock = () => (its.currentTime > begun ? even() : from);
    // Its last samples are still on their way to the ear.
    source.onended = () => {
      timer = setTimeout(() => stand(wav.durationMs), late() * 1000);
    };
    if (its.state !== "running")
      timer = setTimeout(() => {
        close();
        sound();
      }, STARTS_WITHIN_MS);
  }

  function open(): void {
    try {
      // At the file's own rate: the browser's output fits a rate better to the device than a source does.
      const its = new AudioContext({ sampleRate: wav.rate });
      its.onstatechange = () => {
        if (its !== context) return;
        if (its.state === "running") clearTimeout(timer);
        // It ran, and a call came in, say. The reader goes on when they like. (That it ran is asked of its clock: its
        // two changes may both be told after the second.)
        else if (its.currentTime > 0) me.pause();
      };
      context = its;
      its.resume().catch(() => {});
    } catch {
      // None to be had: it goes on without a sound.
    }
  }

  function close(): void {
    const its = context;
    context = source = undefined;
    its?.close().catch(() => {});
  }

  /** Stands at `to`: paused there, or at its end. */
  function stand(to: number): void {
    if (!clock) return;
    at = to;
    clock = undefined;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    if (source) source.onended = null;
    close();
    if (playing === me) playing = undefined;
    const audio = session();
    if (audio && before !== undefined) audio.type = before;
    before = undefined;
    moved(true);
  }

  function draw(): void {
    if (!clock) return;
    if (!shown()) {
      me.pause();
      return;
    }
    moved(false);
    frame = requestAnimationFrame(draw);
  }

  return {
    get playing() {
      return clock !== undefined;
    },
    get atMs() {
      return place();
    },
    play(by) {
      if (clock || !isReaderPress(by)) return;
      // Before anything else changes: there may be no room for it.
      buffer ??= samples();
      playing?.pause();
      playing = me;
      if (at >= wav.durationMs) at = 0;
      const audio = session();
      if (audio) {
        before = audio.type;
        audio.type = "playback";
      }
      clock = () => at;
      try {
        open();
        sound();
      } catch (error) {
        stand(at);
        throw error;
      }
      draw();
    },
    pause: me.pause,
    seek(to) {
      at = Math.min(wav.durationMs, Math.max(0, to));
      if (clock) sound();
      moved(true);
    },
  };
}
