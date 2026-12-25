// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * A picture that is wider than its place (docs/plan.md D236): it is drawn as wide as that, so that the
 * reader sees it whole first, and a button above it shows it at its full size and back. At its full
 * size it scrolls in a box of its own, a tab stop while it does, so that the arrow keys scroll it.
 */
import type { Translator } from "../../core/i18n.ts";
import { addDefaultSheet } from "../../core/styles.ts";
import { buttonNames, h, set, setText } from "../dom.ts";
import css from "./full-size.css?raw";

export interface FullSize {
  /** The button and the box around the picture, for the item's place. */
  readonly nodes: readonly [HTMLElement, HTMLElement];
  /** The picture's own width in CSS pixels, once it is known and when it changes. */
  wide(width: number): void;
  /** The button's word, in the view's language, and the picture's name. */
  say(t: Translator): void;
  stop(): void;
}

export function fullSize(picture: HTMLImageElement): FullSize {
  addDefaultSheet(css);
  let width = 0;
  let space = Number.POSITIVE_INFINITY;
  let word = "";
  /** What the reader chose: it stays while the item changes, and while its place is wide enough. */
  let full = false;
  const button = h("button", {
    type: "button",
    ...buttonNames("full-size"),
    hidden: true,
    onclick: () => {
      full = !full;
      show();
    },
  });
  const box = h("div", { class: "pg-picture" }, picture);
  const show = (): void => {
    // A part of a pixel is no reason for a button. What has the focus keeps it: it goes once that has moved on.
    const wider = width >= space + 1;
    const scrolls = wider && full;
    const pressable = wider || button.matches(":focus");
    const stop = scrolls || box.matches(":focus");
    button.hidden = !pressable;
    setText(button, pressable ? word : "");
    set(button, "aria-pressed", String(full));
    box.classList.toggle("pg-picture-full", scrolls);
    picture.style.width = scrolls ? `${width}px` : "";
    set(box, "tabindex", stop && 0);
    set(box, "role", stop && "group");
    set(box, "aria-label", stop && (picture.alt || word));
  };
  const sizes = new ResizeObserver(([entry]) => {
    if (!entry) return;
    space = entry.contentRect.width;
    show();
  });
  sizes.observe(box);
  for (const node of [button, box]) node.addEventListener("blur", show);
  return {
    nodes: [button, box],
    wide(now) {
      if (now === width) return;
      width = now;
      show();
    },
    say(t) {
      word = t("fullSize");
      show();
    },
    stop: () => sizes.disconnect(),
  };
}
