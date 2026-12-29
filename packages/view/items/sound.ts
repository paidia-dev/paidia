// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * One sound of a page, however many views show it (docs/plan.md D258, D269): its file, its player, the place where the
 * reader holds a slider, and the cues heard there. Two views of one item are two faces of one player: Play in one, or a
 * drag in one, shows in the other, and the sound ends as the last of them is gone or hidden.
 *
 * What makes two items one sound is their data, the same object: a part of an output has the output's own items.
 */
import { rangeHas } from "../../core/ranges.ts";
import { bytesOf } from "../../data/base64.ts";
import { cueEnds, nextCue } from "../../data/cues.ts";
import { readWav, type Wav } from "../../protocol/wav.ts";
import type { Position, Sound, SoundCue } from "../../protocol/index.ts";
import { soundPlayer } from "./sound-player.ts";

/** A view of a sound, as the sound knows it. */
export interface SoundView {
  /** Draws the place. `settled`: it does not move by itself now, so the reader is told of it too. */
  draw(settled: boolean): void;
  /** Whether the reader can still see it. */
  shown(): boolean;
  /** The place of the document under the pointer; none once the code is edited, which the cues are not about any more. */
  pointed(): Position | undefined;
}

/** A cue, and when it ends. */
export interface TimedCue {
  readonly cue: SoundCue;
  readonly endMs: number;
}

export interface PageSound {
  /** Its file; none where the page cannot play it. */
  readonly wav: Wav | undefined;
  readonly durationMs: number;
  readonly cues: readonly TimedCue[];
  readonly playing: boolean;
  /** The place on show: where the reader holds a slider, else what is heard. */
  readonly atMs: number;
  /** The cues heard there: none at the end, and none before the reader has played it or gone to a place in it. */
  heard(): readonly TimedCue[];
  /** The reader pressed Play or Pause. */
  press(event: Event): void;
  pause(): void;
  /** The reader holds a slider there: the sound goes there when they let go. */
  hold(atMs: number): void;
  letGo(): void;
  go(toMs: number): void;
  /** Adds a view, until the function that comes back is called. */
  join(view: SoundView): () => void;
}

/** How far the pointer may go in a press that is still one place's, in CSS pixels. */
const STAYS = 5;

function pageSound(data: Sound): PageSound {
  const read = readWav(bytesOf(data.base64));
  const wav = typeof read === "string" ? undefined : read;
  const durationMs = wav?.durationMs ?? Number.POSITIVE_INFINITY;
  const its = data.cues ?? [];
  const ends = cueEnds(its);
  const cues = its.map((cue, i) => ({ cue, endMs: ends[i] as number }));
  const views = new Set<SoundView>();
  const draw = (settled: boolean) => {
    for (const view of views) view.draw(settled);
  };
  const player = wav && soundPlayer(wav, draw, () => [...views].some((view) => view.shown()));
  let used = false;
  let held: number | undefined;
  const sound: PageSound = {
    wav,
    durationMs,
    cues,
    get playing() {
      return player?.playing === true;
    },
    get atMs() {
      return held ?? player?.atMs ?? 0;
    },
    heard() {
      const at = sound.atMs;
      if (!used || at >= durationMs) return [];
      return cues.filter(({ cue, endMs }) => cue.startMs <= at && at < endMs);
    },
    press(event) {
      if (player?.playing) player.pause();
      else player?.play(event);
      used ||= sound.playing;
      draw(true);
    },
    pause: () => player?.pause(),
    hold(at) {
      used = true;
      held = Math.min(durationMs, Math.max(0, at));
      draw(false);
    },
    letGo() {
      if (held === undefined) return;
      const to = held;
      held = undefined;
      sound.go(to);
    },
    go(to) {
      used = true;
      player?.seek(to);
    },
    join(view) {
      if (views.size === 0) {
        document.addEventListener("pointerdown", pressed, { capture: true, passive: true });
        document.addEventListener("click", clicked, true);
      }
      views.add(view);
      return () => {
        views.delete(view);
        if (views.size > 0) return;
        player?.pause();
        document.removeEventListener("pointerdown", pressed, true);
        document.removeEventListener("click", clicked, true);
      };
    },
  };

  /** Where the pointer went down, for the press that a click ends. */
  let down: PointerEvent | undefined;
  const pressed = (event: PointerEvent) => {
    down = event;
  };
  /** A press in the code goes to where that place is heard next, once the reader uses the sound; a selection does not. */
  const clicked = (event: MouseEvent) => {
    if (!used || !player || !down) return;
    if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > STAYS) return;
    const at = [...views].map((view) => view.pointed()).find(Boolean);
    const cue = at && nextCue(its, player.atMs, ({ range }) => !!range && rangeHas(range, at));
    if (cue) sound.go(cue.startMs);
  };
  return sound;
}

const sounds = new WeakMap<Sound, PageSound>();

/** The sound of an item's data: the same one for each view of it. */
export function soundOf(data: Sound): PageSound {
  const sound = sounds.get(data) ?? pageSound(data);
  sounds.set(data, sound);
  return sound;
}
