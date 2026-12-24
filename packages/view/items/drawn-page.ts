// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A drawn web page, an item of `text/html` (docs/protocol.md §5.3, docs/plan.md D13, D202): its frame,
 * and above it a row of what the page's reader may operate. The frame stays while the page changes:
 * the built-in renderer is told the page again (`frame/html-renderer.ts`).
 *
 * The row (`motion-row.ts`) has a Pause button while something in the page moves by itself for more than
 * five seconds, and a slider for the page's width where the page has a viewport tag, with which it says
 * that it follows the width of its window.
 */
import { type Drawing, drawInFrame } from "../../kernel/index.ts";
import { groundAt, h, set, setText } from "../dom.ts";
import { schemeAt, tokensOf, watchTheme } from "../tokens.ts";
import { motionRow } from "./motion-row.ts";
import type { ItemCtx } from "./types.ts";

/** The narrowest page the slider gives, and its step, in CSS pixels. */
const NARROWEST = 200;
const STEP = 10;

/** The width the reader chose for the pages of a pane; none is the whole of it. */
const widths = new WeakMap<Element, number>();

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
  const t = ctx.translator();
  const pane = box.closest(".pg-output") ?? box;
  let shown = html;
  /** The page follows the width of its window: without that a width of the reader's is none of its. */
  let adapts = false;

  const motion = motionRow(box, () => drawing.update());
  motion.say(t);
  const slider = h("input", {
    type: "range",
    min: String(NARROWEST),
    step: String(STEP),
    oninput: () => {
      if (slider.value === slider.max) widths.delete(pane);
      else widths.set(pane, Number(slider.value));
      measure();
    },
  });
  const name = h("span", {});
  setText(name, t("pageWidth"));
  // The slider says the width itself.
  const words = h("span", { "aria-hidden": "true" });
  const width = h("label", { class: "pg-page-width", part: "page-width", hidden: true });
  width.append(name, slider, words);
  const row = motion.node;
  row.prepend(width);
  const container = h("div", { class: "pg-page-frame" });
  box.replaceChildren(row, container);

  /** The slider goes as far as the pane is wide, and its page is no wider. */
  function measure(): void {
    const room = box.clientWidth;
    const widest = Math.ceil(room / STEP) * STEP;
    const chosen = widths.get(pane);
    const now = adapts && chosen && chosen < room ? chosen : undefined;
    container.style.width = now === undefined ? "" : `${now}px`;
    set(slider, "max", String(widest));
    slider.value = String(now ?? widest);
    const said = t("pixels", { n: t.number(now ?? room, { useGrouping: false }) });
    set(slider, "aria-valuetext", said);
    setText(words, said);
  }
  const sizes = new ResizeObserver(measure);
  sizes.observe(box);

  const theme = watchTheme(box, () => drawing.update());
  const drawing = drawInFrame({
    container,
    packages: ctx.packages,
    renderer: {
      module: "built-in",
      page: () => ({
        html: shown,
        scheme: schemeAt(box),
        ground: groundAt(box),
        lang: t.lang,
        dir: t.dir,
        paused: motion.paused,
      }),
      onPage(facts) {
        ({ adapts } = facts);
        motion.moves(facts.moves);
        width.hidden = !adapts;
        if (adapts) row.hidden = false;
        measure();
      },
    },
    title: ctx.title || t("outputsLabel"),
    texts: { couldNotDraw: t("couldNotDraw"), lang: t.lang, dir: t.dir },
    tokens: (names) => tokensOf(names, theme.token),
    onRemoved() {
      stop();
      onRemoved();
    },
  });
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
