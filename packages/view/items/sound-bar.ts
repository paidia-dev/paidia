// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * The bar of a sound (docs/plan.md D258): Play, a slider and the time, for the views of a sound (`view-sound.ts`,
 * `view-wave.ts`). While the sound plays, or stands where the reader put it, the range of the cues heard there is
 * marked in the code, as a trace marks a step's.
 *
 * - The slider is the way of the keyboard, with its own keys. Its value text follows where the reader settles, and the
 *   bar is no live region: a screen reader would talk into the sound at every second.
 * - It glides (D269): its step is a millisecond, so that it stands where the sound is. A key or a screen reader that
 *   moves it by that goes a step of `stepOf` instead.
 */
import type { Translator } from "../../core/i18n.ts";
import { addDefaultSheet } from "../../core/styles.ts";
import type { Range, Sound } from "../../protocol/index.ts";
import { buttonNames, h, pressedOnce, set, setText, showLabel } from "../dom.ts";
import barCss from "./slider-bar.css?raw";
import css from "./sound-bar.css?raw";
import { type PageSound, soundOf } from "./sound.ts";
import type { ItemCtx } from "./types.ts";

/** How far a key moves the slider: one, two or five times a power of ten, some 200 in the sound. */
export function stepOf(durationMs: number): number {
  const least = Math.max(1, durationMs / 200);
  const ten = 10 ** Math.floor(Math.log10(least));
  return ten * ([1, 2, 5].find((n) => n * ten >= least) ?? 10);
}

/** What a time is told to, in milliseconds: the second, or its tenth where the whole sound has few seconds. */
export const toldTo = (durationMs: number): number => (durationMs < 10_000 ? 100 : 1000);

/** The seconds that are over at `ms`, in whole steps of `to`. */
const secondsAt = (ms: number, to: number) => (Math.floor(ms / to) * to) / 1000;

/** "1:05", or "0:03.2". */
export function clock(ms: number, to: number, t: Translator): string {
  const digits = to < 1000 ? 1 : 0;
  const seconds = secondsAt(ms, to);
  const minutes = Math.floor(seconds / 60);
  return `${t.number(minutes, { useGrouping: false })}:${t.number(seconds - minutes * 60, {
    minimumIntegerDigits: 2,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

export interface SoundBar {
  readonly node: HTMLElement;
  /** The element with the time. */
  readonly time: HTMLElement;
  readonly sound: PageSound | undefined;
  /** The ranges of the cues heard now: none once the code is edited, which they are not about any more. */
  ranges(): Range[];
  /** The item's data, another sound's or the same. */
  take(data: Sound): void;
  update(lang: string | undefined): void;
  destroy(): void;
}

export function createSoundBar(
  ctx: ItemCtx,
  /** Draws what else the view shows of the place: called with each move. */
  drawn: () => void,
  /** What stands between Play and the time: the slider, or what the view draws around it. */
  around: (slider: HTMLElement) => HTMLElement = (slider) => slider,
): SoundBar {
  addDefaultSheet(barCss);
  addDefaultSheet(css);
  let data: Sound | undefined;
  let sound: PageSound | undefined;
  let leave: (() => void) | undefined;
  let stopped = ctx.stopped;
  /** The value that the slider was given last. */
  let given = 0;
  /** Whether the reader moves the slider, and whether with a pointer. */
  let holds = false;
  let byPointer = false;
  /** The ranges last told to the editor, as text. */
  let told = "[]";

  const [play, pause] = [h("span"), h("span")];
  const button = h(
    "button",
    {
      type: "button",
      ...buttonNames("action"),
      onclick: (event: MouseEvent) => sound?.press(event),
    },
    h("span", { class: "pg-says" }, play, pause),
  );
  pressedOnce(button);
  const letGo = () => {
    if (!holds) return;
    holds = false;
    sound?.letGo();
  };
  const slider = h("input", {
    type: "range",
    class: "pg-sound-slider",
    part: "sound-slider",
    min: 0,
    onpointerdown: () => {
      byPointer = true;
    },
    onkeydown: () => {
      byPointer = false;
    },
    oninput: () => {
      holds = true;
      const to = slider.valueAsNumber;
      const step = stepOf(sound?.durationMs ?? 0);
      const by = to - given;
      const least = !byPointer && Math.abs(by) < step;
      sound?.hold(least ? (Math.round(given / step) + Math.sign(by)) * step : to);
    },
    // A key, or the end of a drag. One that ends at the value of the last change is no change, though the sound has
    // gone on since.
    onchange: () => {
      letGo();
      byPointer = false;
    },
    onkeyup: letGo,
    onpointerup: letGo,
    onblur: letGo,
    onfocus: () => draw(true),
  });
  const time = h("bdi", {
    class: "pg-sound-time",
    part: "sound-time",
    dir: "ltr",
    "aria-hidden": "true",
  });
  const node = h(
    "div",
    { class: "pg-sound-bar", part: "sound-bar", "aria-live": "off" },
    button,
    around(slider),
    time,
  );

  const ranges = (): Range[] =>
    ctx.stale ? [] : (sound?.heard() ?? []).flatMap(({ cue }) => (cue.range ? [cue.range] : []));

  /** A time in words: "1 min 5 s", or "3.2 s". */
  const lasting = (ms: number, to: number, t: Translator) =>
    to < 1000
      ? t("durationSeconds", { s: secondsAt(ms, to) })
      : t.duration(secondsAt(ms, to) * 1000);

  function draw(settled: boolean): void {
    drawn();
    const marks = ranges();
    const key = JSON.stringify(marks);
    if (key !== told) {
      told = key;
      ctx.linker?.show(marks);
    }
    if (!sound?.wav) return;
    const t = ctx.translator();
    const { atMs: at, durationMs, playing } = sound;
    showLabel(play, !playing);
    showLabel(pause, playing);
    // The browser has the thumb under the pointer already.
    if (!(holds && byPointer)) slider.value = String(at);
    given = slider.valueAsNumber;
    const to = toldTo(durationMs);
    setText(time, `${clock(at, to, t)} / ${clock(durationMs, to, t)}`);
    if (settled || !slider.matches(":focus"))
      set(
        slider,
        "aria-valuetext",
        t("soundPlace", { at: lasting(at, to, t), total: lasting(durationMs, to, t) }),
      );
  }

  return {
    node,
    time,
    get sound() {
      return sound;
    },
    ranges,
    take(next) {
      if (next === data) return;
      leave?.();
      data = next;
      holds = byPointer = false;
      sound = soundOf(next);
      if (sound.wav) set(slider, "max", Math.ceil(sound.durationMs));
      leave = sound.join({
        draw,
        shown: () => node.isConnected && node.checkVisibility(),
        pointed: () => (ctx.stale ? undefined : ctx.linker?.hovered()),
      });
    },
    update(lang) {
      const t = ctx.translator();
      set(node, "lang", lang && t.lang);
      // As the run is stopped, not whenever its output is drawn: the reader may play what it gave.
      if (ctx.stopped && !stopped) sound?.pause();
      stopped = ctx.stopped;
      setText(play, t("soundPlay"));
      setText(pause, t("soundPause"));
      set(slider, "aria-label", t("soundPosition"));
      draw(false);
    },
    destroy() {
      letGo();
      leave?.();
    },
  };
}
