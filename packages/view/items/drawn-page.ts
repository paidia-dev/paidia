// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * A drawn web page, an item of `text/html` (docs/protocol.md §5.3, docs/plan.md D13, D202): its frame,
 * and above it a row of what the page's reader may operate. The frame stays while the page changes:
 * the built-in renderer is told the page again (`frame/html-renderer.ts`).
 *
 * The row has a Pause button while something in the page moves by itself for more than five seconds
 * (WCAG 2.2.2), and a slider for the page's width where the page has a viewport tag, with which it says
 * that it follows the width of its window.
 */
import { addDefaultSheet } from "../../core/styles.ts";
import { type Drawing, drawInFrame } from "../../kernel/index.ts";
import { h, set, setText } from "../dom.ts";
import { groundAt, schemeAt, tokensAt, watchTheme } from "../tokens.ts";
import css from "./drawn-page.css?raw";
import type { ItemCtx } from "./types.ts";

/** The narrowest page the slider gives, and its step, in CSS pixels. */
const NARROWEST = 200;
const STEP = 10;

/** What the reader chose for the pages of a pane: a press of Run draws the next one in a new frame. */
interface Choice {
  paused: boolean;
  /** The width; none is the whole of the pane. */
  width?: number | undefined;
}
const choices = new WeakMap<Element, Choice>();

/** A drawn page: shows another text in its place, tells its frame what is linked, goes away. */
export interface DrawnPage extends Pick<Drawing, "links" | "close"> {
  show(html: string): void;
}

/** Draws the page `html` into `box`. `onRemoved`: its frame went, since it is not to be trusted. */
export function drawPage(
  box: HTMLElement,
  html: string,
  ctx: ItemCtx,
  onRemoved: () => void,
): DrawnPage {
  addDefaultSheet(css);
  const t = ctx.translator;
  const pane = box.closest(".pg-output") ?? box;
  const choice: Choice = choices.get(pane) ?? { paused: false };
  choices.set(pane, choice);
  let shown = html;
  /** Something moves by itself; the button stays under a focus until that leaves. */
  let moves = false;
  /** The page follows the width of its window: without that a width of the reader's is none of its. */
  let adapts = false;

  const pause = h("button", {
    type: "button",
    class: "pg-action",
    part: "action",
    hidden: true,
    "aria-pressed": String(choice.paused),
    onclick: () => {
      choice.paused = !choice.paused;
      set(pause, "aria-pressed", String(choice.paused));
      drawing.update();
    },
    onblur: () => settle(),
  });
  setText(pause, t("pauseMotion"));
  const slider = h("input", {
    type: "range",
    min: String(NARROWEST),
    step: String(STEP),
    oninput: () => {
      choice.width = slider.value === slider.max ? undefined : Number(slider.value);
      measure();
    },
  });
  const name = h("span", {});
  setText(name, t("pageWidth"));
  // The slider says the width itself.
  const words = h("span", { "aria-hidden": "true" });
  const width = h("label", { class: "pg-page-width", part: "page-width", hidden: true });
  width.append(name, slider, words);
  const row = h("div", { class: "pg-page-row", part: "page-controls", hidden: true });
  row.append(width, pause);
  const container = h("div", { class: "pg-page-frame" });
  box.replaceChildren(row, container);

  /** The button keeps its room once it was there, so the page does not jump as it goes. */
  function settle(): void {
    const needed = moves || pause.matches(":focus");
    pause.style.visibility = needed ? "" : "hidden";
    if (needed) pause.hidden = row.hidden = false;
  }

  /** The slider goes as far as the pane is wide, and its page is no wider. */
  function measure(): void {
    const room = box.clientWidth;
    const widest = Math.ceil(room / STEP) * STEP;
    const now = adapts && choice.width && choice.width < room ? choice.width : undefined;
    container.style.width = now === undefined ? "" : `${now}px`;
    set(slider, "max", String(widest));
    slider.value = String(now ?? widest);
    const said = t("pixels", { n: t.number(now ?? room, { useGrouping: false }) });
    set(slider, "aria-valuetext", said);
    setText(words, said);
  }
  const sizes = new ResizeObserver(measure);
  sizes.observe(box);

  const drawing = drawInFrame({
    container,
    catalog: ctx.catalog,
    renderer: {
      module: "built-in",
      page: () => ({
        html: shown,
        scheme: schemeAt(box),
        ground: groundAt(box),
        lang: t.lang,
        dir: t.dir,
        paused: choice.paused,
      }),
      onPage(facts) {
        ({ moves, adapts } = facts);
        settle();
        width.hidden = !adapts;
        if (adapts) row.hidden = false;
        measure();
      },
    },
    title: ctx.title || t("outputsLabel"),
    texts: { couldNotDraw: t("couldNotDraw"), lang: t.lang, dir: t.dir },
    tokens: (names) => tokensAt(box, names),
    onRemoved() {
      stop();
      onRemoved();
    },
  });
  const theme = watchTheme(box, () => drawing.update());
  theme.look();

  function stop(): void {
    theme.stop();
    sizes.disconnect();
    row.remove();
  }
  return {
    show(next) {
      shown = next;
      drawing.update();
    },
    links: drawing.links,
    close() {
      stop();
      drawing.close();
      container.remove();
    },
  };
}
