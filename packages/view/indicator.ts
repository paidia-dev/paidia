// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The status indicator (docs/plan.md D106, D118): one small ring on the Run button's line for
 * what used to be a line above the code. Its box is always there, so the toolbar never changes
 * size; it draws only after a short delay and stays a minimum time (`createHold` in
 * `@paidia/core/controls`), so a quick download shows nothing and a slow one does not blink. Its words
 * are its accessible name and its tooltip, and the view's live region says them; a failure is a
 * cross in the error colour. An inline SVG with presentation attributes, `currentColor` and no
 * file: the page's policy needs no allowance. Part `indicator`; `docs/styling.md`.
 */
import { type Activity, createHold, NO_ACTIVITY } from "../core/controls/index.ts";
import { h, s, set } from "./dom.ts";

/** The shortest arc, in percent of the ring: 0 % still reads as a ring that turns, not a dot, with round caps too. */
const MINIMUM_ARC = 10;

/** What both drawings are without a sheet too (`unstyled`): small, and in the text's colour. */
const DRAWING = {
  class: "pg-indicator-svg",
  viewBox: "0 0 16 16",
  width: 16,
  height: 16,
  stroke: "currentColor",
  "aria-hidden": "true",
};

export interface Indicator {
  readonly node: HTMLElement;
  /** What is going on now; the indicator holds it back and forward by its own rules. */
  set(activity: Activity): void;
  destroy(): void;
}

export function createIndicator(onShown?: (activity: Activity) => void): Indicator {
  const node = h("span", { class: "pg-indicator", part: "indicator" });
  let drawn: "none" | "busy" | "failed" | undefined;
  let arc: SVGCircleElement | undefined;
  const hold = createHold((activity) => {
    draw(activity);
    onShown?.(activity);
  });

  function draw(shown: Activity): void {
    const kind = shown.kind;
    const known = shown.fraction;
    const percent = Math.round(100 * (known ?? 0));
    set(node, "data-state", kind);
    set(node, "data-determinate", known === undefined ? undefined : true);
    // Idle: out of the accessibility tree. Busy: a progress bar (with its value when known).
    // Failed: an image with the words.
    set(node, "aria-hidden", kind === "none" ? "true" : undefined);
    set(node, "role", kind === "failed" ? "img" : kind === "busy" ? "progressbar" : undefined);
    set(node, "aria-label", kind === "none" ? undefined : shown.text);
    set(node, "title", kind === "none" ? undefined : shown.text);
    const bar = kind === "busy" && known !== undefined;
    set(node, "aria-valuemin", bar ? 0 : undefined);
    set(node, "aria-valuemax", bar ? 100 : undefined);
    set(node, "aria-valuenow", bar ? percent : undefined);
    if (drawn !== kind) {
      drawn = kind;
      arc = undefined;
      if (kind === "none") node.replaceChildren();
      else if (kind === "failed")
        node.replaceChildren(
          s(
            "svg",
            DRAWING,
            s("path", {
              class: "pg-indicator-cross",
              part: "indicator-cross",
              d: "M4.5 4.5l7 7m0-7l-7 7",
              fill: "none",
              "stroke-width": 2,
              "stroke-linecap": "round",
            }),
          ),
        );
      else {
        arc = s("circle", {
          class: "pg-indicator-arc",
          part: "indicator-arc",
          cx: 8,
          cy: 8,
          r: 6.5,
          fill: "none",
          "stroke-width": 2,
          pathLength: 100,
          transform: "rotate(-90 8 8)",
        });
        node.replaceChildren(
          s(
            "svg",
            DRAWING,
            s("circle", {
              class: "pg-indicator-track",
              part: "indicator-track",
              cx: 8,
              cy: 8,
              r: 6.5,
              fill: "none",
              "stroke-width": 2,
              "stroke-opacity": 0.2,
            }),
            arc,
          ),
        );
      }
    }
    if (arc)
      set(
        arc,
        "stroke-dasharray",
        `${known === undefined ? 28 : Math.max(MINIMUM_ARC, percent)} 100`,
      );
  }

  draw(NO_ACTIVITY);
  return { node, set: (activity) => hold.set(activity), destroy: () => hold.dispose() };
}
