// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A canvas that a running program draws on (docs/protocol.md §5.2.2, docs/plan.md D203). The view takes
 * the canvas from the `canvas` feature, shows it in a frame of its own (`drawCanvas`) and hands it to
 * the program. Of several views of one item, the one that the reader sees first has the canvas; the program
 * waits until then. In another view, and where no run draws on it, the item is its words.
 *
 * - The pictures and the program's time stand still while the reader paused them, the canvas is out of
 *   view, or the page is hidden. With `prefers-reduced-motion` they start paused, on the first picture.
 * - The words are the canvas's name, and a new text of them is said to a screen reader.
 * - Where the program reads the keyboard, the row above says when, and how to leave the canvas. Escape
 *   on it puts the focus on the Pause button.
 * - `data-pg-holds` marks a view whose frame cannot be made again: the pane is hidden, not removed, while
 *   another tab shows (`../playground.ts`). Once the view goes for good, its run stops.
 */
import type { TakenCanvas } from "../../core/features/canvas.ts";
import { drawCanvas } from "../../kernel/index.ts";
import type { Item, KindData } from "../../protocol/index.ts";
import { groundAt, h, setText } from "../dom.ts";
import { schemeAt, tokensOf, watchTheme } from "../tokens.ts";
import { type MotionRow, motionRow } from "./motion-row.ts";
import type { ItemCtx, ItemView, ItemViewFactory } from "./types.ts";

const altOf = (item: Item): string =>
  (item.data as KindData<"application/vnd.playground.canvas+json">).alt;

/** How long new words stay in the live region: a screen reader has said them, and they are in the canvas's name. */
const SAID_MS = 4000;

/** A canvas on show. */
interface Shown {
  update(): void;
  close(): void;
}

function show(box: HTMLElement, taken: TakenCanvas, alt: () => string, ctx: ItemCtx): Shown {
  const { asked } = taken;
  const reads = asked.keys === true;
  let inView = true;
  let given = false;
  let closed = false;
  let drawing: Awaited<ReturnType<typeof drawCanvas>> | undefined;
  const changed = () => drawing?.update();
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const row: MotionRow = motionRow(box, changed, still);
  const hint = h("span", { class: "pg-page-hint" });
  if (reads) row.node.prepend(hint);
  const container = h("div", { class: "pg-page-frame" });
  const words = h("span", { class: "pg-sr" });
  let clear: ReturnType<typeof setTimeout> | undefined;
  box.replaceChildren(row.node, container, words);
  box.setAttribute("data-pg-holds", "");

  const seen = new IntersectionObserver((entries) => {
    inView = entries.at(-1)?.isIntersecting === true;
    changed();
  });
  seen.observe(container);
  document.addEventListener("visibilitychange", changed);
  const theme = watchTheme(box, changed);

  function stop(): void {
    closed = true;
    seen.disconnect();
    document.removeEventListener("visibilitychange", changed);
    theme.stop();
    clearTimeout(clear);
    box.removeAttribute("data-pg-holds");
  }
  function close(): void {
    if (closed) return;
    stop();
    drawing?.close();
    taken.leave();
  }
  /** No picture: the frame went, or none was made. */
  function fail(): void {
    if (closed) return;
    close();
    const note = h("p", { class: "pg-note-line pg-item-unknown" });
    setText(note, ctx.translator()("couldNotDraw", { message: alt() }));
    box.replaceChildren(note);
  }

  const t = ctx.translator();
  drawCanvas({
    container,
    packages: ctx.packages,
    asked,
    look: () => ({
      alt: alt(),
      hint: reads ? ctx.translator()("canvasKeys") : "",
      scheme: schemeAt(box),
      ground: groundAt(box),
      held: row.paused || !inView || document.hidden,
      over: taken.over,
    }),
    onCanvas(canvas, view) {
      given = taken.give(canvas, view);
      row.moves(given);
    },
    onView: (view) => taken.tell([{ type: "view", ...view }]),
    onInput: (events) => taken.tell(events),
    onLeave: () => row.focus(),
    title: ctx.title || t("outputsLabel"),
    texts: { couldNotDraw: t("couldNotDraw"), lang: t.lang, dir: t.dir },
    tokens: (names) => tokensOf(names, theme.token),
    onRemoved: fail,
  }).then(
    (made) => {
      drawing = made;
      if (closed) made.close();
      else theme.look();
    },
    () => fail(),
  );
  taken.onOver(() => {
    if (closed) return;
    // The run ended before it had a canvas: there is no picture of it.
    if (!given) {
      close();
      setText(box, alt());
      return;
    }
    row.moves(false);
    hint.remove();
    changed();
  });

  let said = "";
  return {
    update() {
      if (closed) return;
      const tr = ctx.translator();
      row.say(tr);
      setText(hint, reads ? tr("canvasKeys") : "");
      if (alt() !== said) {
        said = alt();
        setText(words, said);
        clearTimeout(clear);
        clear = setTimeout(() => setText(words, ""), SAID_MS);
      }
      changed();
    },
    close,
  };
}

const view: ItemViewFactory = (host, first, ctx): ItemView => {
  const box = h("div", { class: "pg-item pg-item-canvas", part: "item-custom" });
  host.replaceChildren(box);
  let item = first;
  let shown: Shown | undefined;
  /** Whether the words stand for it: not before it is known that it is not in view. */
  let words = false;
  const draw = () => {
    if (shown) shown.update();
    else if (words) setText(box, altOf(item));
  };
  const seen = new IntersectionObserver((entries) => {
    words = true;
    if (entries.at(-1)?.isIntersecting) {
      seen.disconnect();
      const taken = ctx.feature("canvas")?.take(ctx.output ?? "", item.id);
      if (taken) shown = show(box, taken, () => altOf(item), ctx);
    }
    draw();
  });
  seen.observe(box);
  return {
    update(next) {
      item = next;
      draw();
    },
    destroy() {
      seen.disconnect();
      shown?.close();
      box.remove();
    },
  };
};

export default view;
