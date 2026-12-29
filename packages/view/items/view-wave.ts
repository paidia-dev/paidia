// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * A sound as its wave (docs/plan.md D269), for a part of an output with the view `wave`: Play, the wave of the whole
 * sound with a slider over it, and the time. A sound that tells its tracks has a wave for each, with its name. What is
 * heard and said in words stands in the whole output; both are views of one player (`sound.ts`).
 *
 * - The wave is in the SVG twice, cut at the place: what has been heard, and what is ahead. Neither lies under the
 *   other, so each may be empty or half transparent. The line at the place is a path of the SVG, so it stands between
 *   two pixels too: a slider's thumb does not.
 * - The slider is the browser's own, on top, with nothing of it drawn but its focus.
 * - The waves of tracks are in the one SVG too, under one line and one slider. The sheet lays out the names, each with
 *   a room for its wave, and this draws where the rooms are. Layers have none: they share the whole SVG.
 * - How it looks is the page's to say, by the tokens `wave-…`. The sheet reads them, but for the shape, the bars, the
 *   axis and how tracks lie, which this reads (`shape()`), again whenever the page's look or the width changes.
 */
import { addDefaultSheet } from "../../core/styles.ts";
import { waveOf } from "../../data/wave.ts";
import type { Sound, SoundTrack } from "../../protocol/index.ts";
import { h, s, set, setText } from "../dom.ts";
import { watchTheme } from "../tokens.ts";
import { clock, createSoundBar } from "./sound-bar.ts";
import type { ItemViewFactory } from "./types.ts";
import css from "./view-wave.css?raw";
import { fewer, SHAPES } from "./wave-shape.ts";

/** How wide a slice of the wave is, in CSS pixels: wide enough for a curve, and as fine as steps stay calm. */
const SLICE = { smooth: 4, steps: 3 };

/** How many colours there are for tracks. More tracks than that are no layers: two would look the same. */
const COLOURS = 5;

/** The times that the marks of an axis may be apart, in milliseconds. */
const APART = [
  100, 200, 500, 1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000,
];

const colour = (track: number) => `pg-wave-colour-${(track % COLOURS) + 1}`;

const view: ItemViewFactory = (host, _first, ctx) => {
  addDefaultSheet(css);
  // Each reaches a unit over the wave on its other sides, for the outline.
  const [played, coming] = [s("g", { transform: "translate(1 1)" }), s("g")];
  const heard = s("svg", { class: "pg-wave-heard", x: -1, y: -1, height: 4 }, played);
  const ahead = s("svg", { class: "pg-wave-ahead", y: -1, height: 4 }, coming);
  const line = s("path", { class: "pg-wave-playhead" });
  const zero = s("path", { class: "pg-wave-zero" });
  const wave = s(
    "svg",
    { class: "pg-wave", part: "sound-wave", preserveAspectRatio: "none", "aria-hidden": "true" },
    ahead,
    heard,
    zero,
    line,
  );
  const axis = s("svg", { class: "pg-wave-axis", part: "sound-axis", "aria-hidden": "true" });
  const alt = h("p", { class: "pg-sound-alt", part: "sound-alt", dir: "auto" });
  const box = h("div", {
    class: "pg-item pg-item-sound pg-item-wave",
    part: "item-sound",
    role: "group",
  });
  host.replaceChildren(box);
  const names = h("ul", { class: "pg-wave-names" });
  const frame = h("div", { class: "pg-wave-box" }, names);

  /** The tracks whose names stand there. */
  let named: readonly SoundTrack[] = [];
  /** How many slices the wave is drawn in, each a unit of the SVG wide. */
  let slices = 0;
  /** What the last drawing went by. */
  let drawn = "";

  /** Draws the place. */
  function place(): void {
    if (!bar.sound || slices === 0) return;
    const x = (bar.sound.atMs / bar.sound.durationMs) * slices;
    set(heard, "width", x + 1);
    set(ahead, "x", x);
    set(ahead, "width", slices + 1 - x);
    set(coming, "transform", `translate(${-x} 1)`);
    set(line, "d", `M${x} 0V2`);
  }
  const bar = createSoundBar(ctx, place, (slider) => {
    frame.append(h("div", { class: "pg-wave-track" }, wave, slider), axis);
    return frame;
  });

  /** The tracks that the page shows, their names in place; none if it shows the one wave of the whole. */
  function tracks(): readonly SoundTrack[] {
    const how = theme.token("wave-tracks");
    const shown = (how !== "none" && data?.tracks) || [];
    const layers = how === "layers" && shown.length <= COLOURS && !forced.matches;
    frame.classList.toggle("pg-wave-rows", shown.length > 0 && !layers);
    frame.classList.toggle("pg-wave-layers", shown.length > 0 && layers);
    if (shown !== named)
      names.replaceChildren(
        ...shown.map(({ title }, i) =>
          h(
            "li",
            // One without a name is a row to see, and nothing to read out.
            { class: colour(i), "aria-hidden": title === undefined && "true" },
            title && h("span", { class: "pg-wave-name", part: "sound-track", dir: "auto" }, title),
            h("span", { class: "pg-wave-room" }),
          ),
        ),
      );
    named = shown;
    return shown;
  }

  /** Draws the wave for the width that it has now, in the shape that the page asks for. */
  function shape(): void {
    const { wav, durationMs = 0 } = bar.sound ?? {};
    const shown = tracks();
    const { width, height, top } = wave.getBoundingClientRect();
    if (!wav || width === 0 || height === 0) return;
    const word = theme.token("wave-shape");
    const name = Object.hasOwn(SHAPES, word) ? (word as keyof typeof SHAPES) : "smooth";
    // The sheet puts these lengths where the browser turns any into pixels, `0.2rem` too.
    const pixels = (token: string, used: string) => {
      theme.token(token); // so that a change draws the wave again
      return Math.max(0, Number.parseFloat(used) || 0);
    };
    const { columnWidth, columnGap } = getComputedStyle(wave);
    const [wide, gap] =
      name === "bars"
        ? [Math.max(1, pixels("wave-bar-width", columnWidth)), pixels("wave-bar-gap", columnGap)]
        : [SLICE[name], 0];
    const many = Math.max(1, Math.round(width / (wide + gap)));
    const share = gap / (wide + gap);
    // Silence is a line, of a pixel and a half with its outline.
    const outline = pixels(
      shown.length > 0 ? "wave-track-stroke-width" : "wave-stroke-width",
      getComputedStyle(ahead).strokeWidth,
    );
    const least = Math.max(0.5, 1.5 - outline);
    const timed = theme.token("wave-axis") !== "none";
    const t = ctx.translator();
    // The browser's slider runs from the right where the text does.
    const rtl = axis.matches(":dir(rtl)");
    // Where each track is drawn: its room, or the whole.
    const rooms = Array.from(names.children, (row) => {
      const room = (row.lastChild as Element).getBoundingClientRect();
      return room.height > 0 ? { top: room.top - top, height: room.height } : { top: 0, height };
    });
    const now = [
      ...[name, many, share, least, height, timed && `${width} ${t.lang} ${rtl}`],
      ...rooms.flatMap((room) => [room.top, room.height]),
    ].join();
    if (now === drawn) return;
    drawn = now;
    slices = many;
    set(wave, "viewBox", `0 0 ${slices} 2`);
    /** The path of a wave in a room, and the line through its middle. */
    const draw = (all: readonly number[], room = { top: 0, height }, look?: string) => {
      const loud = all.length > 0 ? fewer(all, many) : [0];
      const heights = loud.map((value) => Math.max(least / room.height, value));
      const from = (2 * room.top) / height;
      const high = room.height / height;
      const path = s("path", {
        class: look,
        d: SHAPES[name](heights, share),
        transform: `translate(0 ${from}) scale(${slices / heights.length} ${high})`,
      });
      return {
        path,
        loud: loud.reduce((sum, value) => sum + value, 0) / loud.length,
        middle: from + high,
      };
    };
    const waves =
      shown.length > 0
        ? shown.map((track, i) => draw(track.wave, rooms[i], colour(i)))
        : [draw(waveOf(wav, many))];
    set(zero, "d", waves.map(({ middle }) => `M0 ${middle}H${slices}`).join(""));
    // Of layers the quieter are in front.
    const paths = waves.sort((a, b) => b.loud - a.loud).map(({ path }) => path);
    played.replaceChildren(...paths);
    coming.replaceChildren(...paths.map((path) => path.cloneNode()));
    axis.replaceChildren(...(timed ? marks(durationMs, width, rtl) : []));
    place();
  }

  /** The marks of the axis: at round times, as many as have room for their words. */
  function marks(durationMs: number, width: number, rtl: boolean): SVGElement[] {
    // The time beside the wave is two of them and more.
    const word = bar.time.getBoundingClientRect().width / 2;
    const each = APART.find((ms) => (ms / durationMs) * width >= 1.5 * word) ?? durationMs;
    const list: SVGElement[] = [];
    for (let ms = 0; (ms / durationMs) * width + word / 2 <= width; ms += each) {
      const share = (ms / durationMs) * 100;
      const x = `${rtl ? 100 - share : share}%`;
      const told = clock(ms, Math.min(1000, each), ctx.translator());
      list.push(s("line", { x1: x, x2: x, y2: 4 }), s("text", { x, y: "1.4em" }, told));
    }
    return list;
  }

  const theme = watchTheme(wave, shape);
  // Where the reader's system has few colours, no layer is told from another.
  const forced = matchMedia("(forced-colors: active)");
  forced.addEventListener("change", shape);
  const sizes = new ResizeObserver(shape);
  sizes.observe(wave);
  let data: Sound | undefined;
  return {
    update(item) {
      const other = item.data !== data;
      if (other) {
        data = item.data as Sound;
        bar.take(data);
        drawn = "";
        set(box, "aria-label", data.alt);
        // What cannot be played has its words here too.
        setText(alt, data.alt);
        box.replaceChildren(bar.sound?.wav ? bar.node : alt);
      }
      set(box, "lang", item.lang);
      bar.update(item.lang);
      if (other) theme.look();
      else shape();
    },
    destroy() {
      theme.stop();
      forced.removeEventListener("change", shape);
      sizes.disconnect();
      bar.destroy();
      box.remove();
    },
  };
};

export default view;
