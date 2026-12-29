// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * A sound (docs/protocol.md §5.3, docs/plan.md D258): what is heard in words, a bar with Play, a slider and the
 * time, and the texts of its cues. While it plays, or stands where the reader put it, the cues heard there are
 * marked: the text in the transcript, the range in the code, as a trace marks a step's. A press on a text goes to
 * where it is said; one in the code to where that is heard next.
 *
 * - The slider is the way of the keyboard, with its own keys; the texts are no stops of the Tab key, since there
 *   may be hundreds. Its value text follows where the reader settles, and the bar is no live region: a screen
 *   reader would talk into the sound at every second.
 * - Nothing scrolls by itself, neither the page nor the code: the reader may be reading elsewhere.
 * - A file that the page cannot play has no bar: its words stay.
 */
import type { Translator } from "../../core/i18n.ts";
import { addDefaultSheet } from "../../core/styles.ts";
import { rangeHas } from "../../core/ranges.ts";
import { bytesOf } from "../../data/base64.ts";
import { cueEnds, nextCue } from "../../data/cues.ts";
import { readWav } from "../../data/wav.ts";
import type { Range, Sound, SoundCue } from "../../protocol/index.ts";
import { buttonNames, h, pressedOnce, set, setText, showLabel } from "../dom.ts";
import { restingOn } from "../linker.ts";
import { createLinks } from "./links.ts";
import barCss from "./slider-bar.css?raw";
import { type SoundPlayer, soundPlayer } from "./sound-player.ts";
import type { ItemViewFactory } from "./types.ts";
import css from "./view-sound.css?raw";

/** A cue on show: when it ends, and its words' element. */
interface Shown {
  readonly cue: SoundCue;
  readonly endMs: number;
  readonly words: HTMLElement | undefined;
}

/** The slider's step: one, two or five times a power of ten, some 200 in the sound. */
export function stepOf(durationMs: number): number {
  const least = Math.max(1, durationMs / 200);
  const ten = 10 ** Math.floor(Math.log10(least));
  return ten * ([1, 2, 5].find((n) => n * ten >= least) ?? 10);
}

/** How far the pointer may go in a press that is still one place's, in CSS pixels. */
const STAYS = 5;

const view: ItemViewFactory = (host, _first, ctx) => {
  addDefaultSheet(barCss);
  addDefaultSheet(css);
  let data: Sound | undefined;
  let durationMs = 0;
  let player: SoundPlayer | undefined;
  let cues: readonly Shown[] = [];
  /** The reader played it or went to a place in it: before that, it marks nothing. */
  let used = false;
  let stopped = false;
  /** Where the reader holds the slider: the sound goes there when they let go. */
  let held: number | undefined;
  /** The ranges last told to the editor, as text. */
  let told = "[]";

  const [play, pause] = [h("span"), h("span")];
  const button = h(
    "button",
    {
      type: "button",
      ...buttonNames("action"),
      onclick: (event: MouseEvent) => {
        if (player?.playing) player.pause();
        else player?.play(event);
        used ||= player?.playing === true;
        draw(true);
      },
    },
    h("span", { class: "pg-says" }, play, pause),
  );
  pressedOnce(button);
  const letGo = () => {
    if (held === undefined) return;
    const to = held;
    held = undefined;
    go(to);
  };
  const slider = h("input", {
    type: "range",
    class: "pg-sound-slider",
    part: "sound-slider",
    min: 0,
    oninput: () => {
      used = true;
      held = Number(slider.value);
      draw(false);
    },
    // A key, or the end of a drag. One that ends at the value of the last change is no change, though the sound has
    // gone on since.
    onchange: letGo,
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
  const bar = h(
    "div",
    { class: "pg-sound-bar", part: "sound-bar", "aria-live": "off" },
    button,
    slider,
    time,
  );
  const alt = h("p", { class: "pg-sound-alt", part: "sound-alt", dir: "auto" });
  const text = h("p", { class: "pg-sound-text", part: "sound-text" });
  const box = h("div", { class: "pg-item pg-item-sound", part: "item-sound", role: "group" });
  host.replaceChildren(box);

  /** The place on show: where the slider is held, else what is heard. */
  const place = () => held ?? player?.atMs ?? 0;
  /** The cues heard at the place, none at the end. */
  const heard = (): readonly Shown[] => {
    const at = place();
    if (!used || at >= durationMs) return [];
    return cues.filter(({ cue, endMs }) => cue.startMs <= at && at < endMs);
  };
  /** Their ranges: none once the code is edited, which they are not about any more. */
  const ranges = (): Range[] =>
    ctx.stale ? [] : heard().flatMap(({ cue }) => (cue.range ? [cue.range] : []));
  const links = createLinks({
    get linker() {
      const linker = restingOn(ctx.linker, ranges);
      // A press on the words goes there in the sound. The page does not leave the player for the code.
      return linker && { ...linker, show: (marks: readonly Range[]) => linker.show(marks) };
    },
  });

  function go(toMs: number): void {
    used = true;
    player?.seek(toMs);
  }

  /** Whether a time is told to the tenth: where the whole sound has few seconds. */
  const tenths = () => durationMs < 10_000;
  /** The whole seconds, or tenths, that are over at `ms`. */
  const secondsAt = (ms: number) => (tenths() ? Math.floor(ms / 100) / 10 : Math.floor(ms / 1000));

  /** "1:05", or "0:03.2". */
  function clock(ms: number, t: Translator): string {
    const digits = tenths() ? 1 : 0;
    const seconds = secondsAt(ms);
    const minutes = Math.floor(seconds / 60);
    return `${t.number(minutes, { useGrouping: false })}:${t.number(seconds - minutes * 60, {
      minimumIntegerDigits: 2,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })}`;
  }

  /** The same in words: "1 min 5 s", or "3.2 s". */
  const lasting = (ms: number, t: Translator) =>
    tenths() ? t("durationSeconds", { s: secondsAt(ms) }) : t.duration(secondsAt(ms) * 1000);

  /** Draws the place. `settled`: the reader is told of it too, where the focus is on the slider. */
  function draw(settled: boolean): void {
    const at = place();
    const now = new Set(heard());
    for (const shown of cues)
      if (shown.words) set(shown.words, "aria-current", now.has(shown) && "true");
    const marks = ranges();
    const key = JSON.stringify(marks);
    if (key !== told) {
      told = key;
      ctx.linker?.show(marks);
    }
    if (!player) return;
    const t = ctx.translator();
    showLabel(play, !player.playing);
    showLabel(pause, player.playing);
    if (held === undefined) slider.value = String(at);
    setText(time, `${clock(at, t)} / ${clock(durationMs, t)}`);
    if (settled || !slider.matches(":focus"))
      set(
        slider,
        "aria-valuetext",
        t("soundPlace", { at: lasting(at, t), total: lasting(durationMs, t) }),
      );
  }

  /** The words of the bar, in the reader's language. */
  function say(): void {
    const t = ctx.translator();
    setText(play, t("soundPlay"));
    setText(pause, t("soundPause"));
    set(slider, "aria-label", t("soundPosition"));
  }

  function take(sound: Sound): void {
    player?.pause();
    used = false;
    held = undefined;
    links.clear();
    const wav = readWav(bytesOf(sound.base64));
    player =
      typeof wav === "string"
        ? undefined
        : soundPlayer(wav, draw, () => bar.isConnected && bar.checkVisibility());
    durationMs = typeof wav === "string" ? Number.POSITIVE_INFINITY : wav.durationMs;
    const its = sound.cues ?? [];
    const ends = cueEnds(its);
    // Its direction comes last: a browser looks for it in the whole text again at each piece that is added.
    text.removeAttribute("dir");
    text.replaceChildren();
    cues = its.map((cue, i) => {
      // The spaces around the words are the transcript's: no line is drawn under them.
      const whole = cue.text ?? "";
      const said = whole.trim();
      const from = whole.length - whole.trimStart().length;
      const [before, after] = [whole.slice(0, from), whole.slice(from + said.length)];
      const words = said
        ? h("span", { class: "pg-sound-cue", part: "sound-cue" }, said)
        : undefined;
      if (words && player) {
        words.addEventListener("click", () => go(cue.startMs));
        words.classList.add("pg-linkable");
      }
      if (words) links.add(words, cue.range, null);
      text.append(before, ...(words ? [words] : []), after);
      return { cue, endMs: ends[i] as number, words };
    });
    set(box, "aria-label", sound.alt);
    setText(alt, sound.alt);
    if (player) {
      const step = stepOf(durationMs);
      set(slider, "step", step);
      set(slider, "max", Math.ceil(durationMs / step) * step);
    }
    box.replaceChildren(
      alt,
      ...(player ? [bar] : []),
      ...(cues.some(({ words }) => words) ? [text] : []),
    );
    text.dir = "auto";
  }

  /** Where the pointer went down, for the press that a click ends. */
  let down: PointerEvent | undefined;
  const pressed = (event: PointerEvent) => {
    down = event;
  };
  /** A press in the code goes to where that place is heard next, once the reader uses the sound; a selection does not. */
  const clicked = (event: MouseEvent) => {
    if (!used || !player || ctx.stale || !down) return;
    if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > STAYS) return;
    const at = ctx.linker?.hovered();
    const cue =
      at && nextCue(data?.cues ?? [], player.atMs, ({ range }) => !!range && rangeHas(range, at));
    if (cue) go(cue.startMs);
  };
  document.addEventListener("pointerdown", pressed, { capture: true, passive: true });
  document.addEventListener("click", clicked, true);

  return {
    update(item) {
      if (item.data !== data) {
        data = item.data as Sound;
        take(data);
      }
      set(box, "lang", item.lang);
      set(bar, "lang", item.lang && ctx.translator().lang);
      // As the run is stopped, not whenever its output is drawn: the reader may play what it gave.
      if (ctx.stopped && !stopped) player?.pause();
      stopped = ctx.stopped;
      say();
      links.refresh();
      draw(false);
    },
    destroy() {
      player?.pause();
      document.removeEventListener("pointerdown", pressed, true);
      document.removeEventListener("click", clicked, true);
      box.remove();
    },
  };
};

export default view;
