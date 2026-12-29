// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * The steps of a run (docs/protocol.md §5.3, docs/plan.md D198): a slider and the buttons Back and
 * Next move through them, and the items of the step shown are drawn under them, each by its own view.
 * The step's place is in words beside the slider, and said to a screen reader when the reader settles
 * on a step, not at every value a drag passes: the slider's own value text follows the `change` event
 * (a key, or the release of a drag), the buttons say it in a status. The keys are the slider's own.
 * It opens at the item's `start`, and an item that comes in its place moves on to its own, until the reader has moved.
 * The step's range is marked in the code until the code is edited. What the steps hold is as tall as
 * the tallest step shown so far, so that nothing below moves from step to step (D106).
 */
import { addDefaultSheet } from "../../core/styles.ts";
import type { Item, KindData, Range } from "../../protocol/index.ts";
import { buttonNames, type Entry, h, set, setText } from "../dom.ts";
import { restingOn } from "../linker.ts";
import barCss from "./slider-bar.css?raw";
import type { ItemViewFactory } from "./types.ts";
import css from "./view-trace.css?raw";

type Trace = KindData<"application/vnd.playground.trace+json">;

const view: ItemViewFactory = (host, _first, ctx) => {
  addDefaultSheet(barCss);
  addDefaultSheet(css);
  let data: Trace | undefined;
  let lang: string | undefined;
  let at = 0;
  /** The reader has chosen a step: what comes in this item's place no longer does. */
  let chosen = false;
  /** The items of the step shown: what the frames of its items are drawn among. */
  let shown: readonly Item[] = [];
  /** The tallest the step's items have been since the trace came, at the width `floorWidth`. */
  let floor = 0;
  let floorWidth = 0;
  /** The range last told to the editor, as text. */
  let told = "[]";
  const entries: Entry<Item>[] = [];

  const slider = h("input", {
    type: "range",
    class: "pg-trace-slider",
    part: "trace-slider",
    min: 0,
    step: 1,
    oninput: () => go(Number(slider.value)),
    // A key, or the end of a drag: where the reader settled.
    onchange: () => settle(false),
  });
  const button = (step: -1 | 1) =>
    h("button", {
      type: "button",
      ...buttonNames("action"),
      onclick: () => {
        go(at + step);
        settle(true);
      },
    });
  const [back, next] = [button(-1), button(1)];
  const bar = h("div", { class: "pg-trace-bar", part: "trace-bar" }, back, slider, next);
  const number = h("span", { class: "pg-step-place" });
  const title = h("span", { class: "pg-step-title" });
  // The static copy's too, and copied with the words.
  const space = document.createTextNode(" ");
  const place = h("p", { class: "pg-trace-place", part: "trace-place", "aria-hidden": "true" });
  const status = h("span", { class: "pg-sr", role: "status" });
  const body = h("div", { class: "pg-trace-body", part: "trace-body" });
  const more = h("p", { class: "pg-note-line" });
  const box = h(
    "div",
    { class: "pg-item pg-item-trace", part: "item-trace", role: "group" },
    bar,
    place,
    status,
    body,
  );
  host.replaceChildren(box);

  const steps = () => data?.steps ?? [];
  /** The step's range for the editor: none once the code is edited, which the range is not about any more. */
  const range = (): Range[] => {
    const r = steps()[at]?.range;
    return r && !ctx.stale ? [r] : [];
  };
  /** What a frame in the step shows of the code: what it points at, else the step's range. */
  const inner = () => restingOn(ctx.linker, range);
  const words = () => {
    const step = steps()[at];
    return `${ctx.translator()("traceStep", { n: at + 1, total: steps().length })}${step?.title === undefined ? "" : ` ${step.title}`}`;
  };

  /** The tallest the step's items have been, kept as a floor. */
  const measure = () => {
    const height = body.offsetHeight;
    if (height <= floor) return;
    floor = height;
    floorWidth = body.offsetWidth;
    body.style.minHeight = `${floor}px`;
  };
  // A box of another width lays the items out another way (a phone turned round): what was seen at the
  // old one says nothing, and the floor is measured again.
  const observer = new ResizeObserver(() => {
    if (floor === 0 || body.offsetWidth === floorWidth) return;
    floor = 0;
    body.style.minHeight = "";
    measure();
  });
  observer.observe(body);

  function go(index: number): void {
    const to = Math.max(0, Math.min(steps().length - 1, index));
    if (to === at) return;
    chosen = true;
    at = to;
    draw();
  }

  /** The reader has settled on the step: its words are the slider's value text, and a button says them too. */
  function settle(say: boolean): void {
    const text = words();
    set(slider, "aria-valuetext", text);
    if (say) setText(status, text);
  }

  function draw(): void {
    const t = ctx.translator();
    const step = steps()[at];
    set(slider, "max", Math.max(0, steps().length - 1));
    if (slider.value !== String(at)) slider.value = String(at);
    set(slider, "aria-label", t("traceLabel"));
    set(box, "aria-label", t("traceLabel"));
    setText(back, t("traceBack"));
    setText(next, t("traceNext"));
    set(back, "aria-disabled", at === 0 && "true");
    set(next, "aria-disabled", at >= steps().length - 1 && "true");
    setText(number, t("traceStep", { n: at + 1, total: steps().length }));
    const head = step?.title === undefined ? [number] : [number, space, title];
    if (
      place.childNodes.length !== head.length ||
      head.some((node, i) => place.childNodes[i] !== node)
    )
      place.replaceChildren(...head);
    setText(title, step?.title ?? "");
    set(title, "lang", lang);
    shown = (step?.items ?? []) as Item[];
    shown.forEach((item, i) => {
      entries[i] ??= ctx.entry(item, () => shown, inner, measure);
      entries[i]?.update(item);
    });
    while (entries.length > shown.length) {
      const gone = entries.pop() as Entry<Item>;
      gone.destroy?.();
      gone.node.parentNode?.removeChild(gone.node);
    }
    if (
      entries.some((entry, i) => body.childNodes[i] !== entry.node) ||
      body.childNodes.length !== entries.length
    )
      body.replaceChildren(...entries.map((entry) => entry.node));
    if (data?.more === undefined) more.remove();
    else {
      setText(more, t("traceMore"));
      if (!more.parentNode) box.append(more);
    }
    const ranges = range();
    const key = JSON.stringify(ranges);
    if (key !== told) {
      told = key;
      ctx.linker?.show(ranges);
    }
    measure();
  }

  return {
    update(item) {
      if (item.data !== data) {
        data = item.data as Trace;
        lang = item.lang;
        at = chosen ? Math.min(at, data.steps.length - 1) : (data.start ?? 0);
        floor = 0;
        body.style.minHeight = "";
        draw();
        settle(false);
        return;
      }
      draw();
    },
    destroy() {
      observer.disconnect();
      for (const entry of entries) entry.destroy?.();
      entries.length = 0;
      box.remove();
    },
  };
};

export default view;
