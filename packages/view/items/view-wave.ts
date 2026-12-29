// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * A sound as its wave (docs/plan.md D269), for a part of an output with the view `wave`: Play, the wave of the whole
 * sound with a slider over it, and the time. What is heard and said in words stands in the whole output; both are views
 * of one player (`sound.ts`).
 *
 * - The wave is in the SVG twice, cut at the place: what has been heard, and what is ahead. Neither lies under the
 *   other, so each may be empty or half transparent. The line at the place is a path of the SVG, so it stands between
 *   two pixels too: a slider's thumb does not.
 * - The slider is the browser's own, on top, with nothing of it drawn but its focus.
 * - How it looks is the page's to say, by the tokens `wave-…`. The sheet reads them, but for the shape, the bars and
 *   the axis, which this reads (`shape()`), again whenever the page's look or the width changes.
 */
import { addDefaultSheet } from "../../core/styles.ts";
import { waveOf } from "../../data/wav.ts";
import type { Sound } from "../../protocol/index.ts";
import { h, s, set, setText } from "../dom.ts";
import { watchTheme } from "../tokens.ts";
import { clock, createSoundBar } from "./sound-bar.ts";
import type { ItemViewFactory } from "./types.ts";
import css from "./view-wave.css?raw";
import { SHAPES } from "./wave-shape.ts";

/** How wide a slice of the wave is, in CSS pixels: wide enough for a curve, and as fine as steps stay calm. */
const SLICE = { smooth: 4, steps: 3 };

/** The times that the marks of an axis may be apart, in milliseconds. */
const APART = [
  100, 200, 500, 1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000,
];

const view: ItemViewFactory = (host, _first, ctx) => {
  addDefaultSheet(css);
  // Each reaches a unit over the wave on its other sides, for the outline.
  const [played, coming] = [s("path", { transform: "translate(1 1)" }), s("path")];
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
  const bar = createSoundBar(ctx, place, (slider) =>
    h("span", { class: "pg-wave-box" }, h("span", { class: "pg-wave-track" }, wave, slider), axis),
  );

  /** Draws the wave for the width that it has now, in the shape that the page asks for. */
  function shape(): void {
    const { width, height } = wave.getBoundingClientRect();
    const { wav, durationMs = 0 } = bar.sound ?? {};
    if (!wav || width === 0 || height === 0) return;
    const word = theme.token("wave-shape");
    const name = Object.hasOwn(SHAPES, word) ? (word as keyof typeof SHAPES) : "smooth";
    const pixels = (token: string) => Math.max(0, Number.parseFloat(theme.token(token)) || 0);
    const [wide, gap] =
      name === "bars"
        ? [Math.max(1, pixels("wave-bar-width")), pixels("wave-bar-gap")]
        : [SLICE[name], 0];
    const many = Math.max(1, Math.round(width / (wide + gap)));
    const share = gap / (wide + gap);
    const timed = theme.token("wave-axis") !== "none";
    const t = ctx.translator();
    // The browser's slider runs from the right where the text does.
    const rtl = axis.matches(":dir(rtl)");
    const now = [name, many, share, height, timed && `${width} ${t.lang} ${rtl}`].join();
    if (now === drawn) return;
    drawn = now;
    // Silence is a line, of a pixel and a half.
    const heights = waveOf(wav, many).map((loud) => Math.max(1.5 / height, loud));
    slices = heights.length;
    set(wave, "viewBox", `0 0 ${slices} 2`);
    set(zero, "d", `M0 1H${slices}`);
    const outline = SHAPES[name](heights, share);
    for (const path of [played, coming]) set(path, "d", outline);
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
      sizes.disconnect();
      bar.destroy();
      box.remove();
    },
  };
};

export default view;
