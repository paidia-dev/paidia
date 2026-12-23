// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * The row above an item that moves by itself, a drawn web page (D202) or a program's canvas (D203),
 * with its Pause button (WCAG 2.2.2). What the reader chose stays with the pane: a press of Run draws
 * the next picture in a new frame.
 */
import type { Translator } from "../../core/i18n.ts";
import { addDefaultSheet } from "../../core/styles.ts";
import { h, set, setText } from "../dom.ts";
import css from "./drawn-page.css?raw";

const choices = new WeakMap<Element, boolean>();

export interface MotionRow {
  /** The row, hidden until something is in it. */
  readonly node: HTMLElement;
  readonly paused: boolean;
  /** Something moves, or nothing does any more; the button stays under a focus until that leaves. */
  moves(on: boolean): void;
  /** Puts the focus on the button, for the reader who left what moves. */
  focus(): void;
  /** Its words, in the view's language. */
  say(t: Translator): void;
}

/** The row for an item in `box`. `start`: whether it is paused before the reader chose. */
export function motionRow(box: HTMLElement, onPause: () => void, start = false): MotionRow {
  addDefaultSheet(css);
  const pane = box.closest(".pg-output") ?? box;
  let paused = choices.get(pane) ?? start;
  let moving = false;
  const pause = h("button", {
    type: "button",
    class: "pg-action",
    part: "action",
    hidden: true,
    "aria-pressed": String(paused),
    onclick: () => {
      paused = !paused;
      choices.set(pane, paused);
      set(pause, "aria-pressed", String(paused));
      onPause();
    },
    onblur: () => settle(),
  });
  const node = h("div", { class: "pg-page-row", part: "page-controls", hidden: true }, pause);

  /** The button keeps its room once it was there, so what is below does not jump as it goes. */
  function settle(): void {
    const needed = moving || pause.matches(":focus");
    pause.style.visibility = needed ? "" : "hidden";
    if (needed) pause.hidden = node.hidden = false;
  }
  return {
    node,
    get paused() {
      return paused;
    },
    moves(on) {
      moving = on;
      settle();
    },
    focus() {
      pause.style.visibility = "";
      pause.focus();
    },
    say: (t) => setText(pause, t("pauseMotion")),
  };
}
