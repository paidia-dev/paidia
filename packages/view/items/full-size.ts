// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * A picture that is wider than its place (docs/plan.md D236): it is drawn as wide as that, so that the
 * reader sees it whole first, and a button above it shows it at its full size and back. At its full
 * size it scrolls in a box of its own, a tab stop while it does, so that the arrow keys scroll it.
 *
 * In the same box lie the areas of a picture that has some (D268), a chunk of their own (`areas.ts`), and then the
 * box is a group with the picture's name.
 *
 * After the box stands what the item's `text` says, for a screen reader alone (D185): a line at a time, and never
 * announced, since the picture's name is what came.
 */
import type { Translator } from "../../core/i18n.ts";
import { addDefaultSheet } from "../../core/styles.ts";
import type { Box } from "../../data/areas.ts";
import { linesBeside } from "../../data/one-line.ts";
import type { Item } from "../../protocol/index.ts";
import { buttonNames, h, set, setText } from "../dom.ts";
import type { Areas } from "./areas.ts";
import css from "./full-size.css?raw";
import type { ItemCtx } from "./types.ts";

const AREAS = { load: () => import("./areas.ts").then((m) => m.areasOver) };

export interface FullSize {
  /** The button, the box around the picture and the words for it, for the item's place. */
  readonly nodes: readonly [HTMLElement, HTMLElement, HTMLElement];
  /** The picture's own width in CSS pixels, once it is known and when it changes. */
  wide(width: number): void;
  /** The button's word, in the view's language, the picture's name, and the item's words beside it. */
  say(t: Translator, item: Item): void;
  /** The item's areas and what is linked in them now; `view` is what the picture shows, in their units. */
  areas(item: Item, view: Box | undefined): void;
  stop(): void;
}

export function fullSize(
  picture: HTMLImageElement,
  ctx: Pick<ItemCtx, "linker" | "stale">,
): FullSize {
  addDefaultSheet(css);
  let width = 0;
  let space = Number.POSITIVE_INFINITY;
  let word = "";
  /** What the reader chose: it stays while the item changes, and while its place is wide enough. */
  let full = false;
  let over: Promise<Areas | undefined> | undefined;
  let hasAreas = false;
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
  const words = h("div", { class: "pg-sr", "aria-live": "off" });
  let said = "";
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
    set(box, "role", (stop || hasAreas) && "group");
    set(box, "aria-label", (stop || hasAreas) && (picture.alt || word));
  };
  const sizes = new ResizeObserver(([entry]) => {
    if (!entry) return;
    space = entry.contentRect.width;
    show();
  });
  sizes.observe(box);
  for (const node of [button, box]) node.addEventListener("blur", show);
  return {
    nodes: [button, box, words],
    wide(now) {
      if (now === width) return;
      width = now;
      show();
    },
    say(t, item) {
      word = t("fullSize");
      show();
      const areas = ctx.linker ? item.areas : undefined;
      const lines = linesBeside(
        picture.alt,
        item.text,
        areas?.map((area) => area.label),
      );
      set(words, "lang", item.lang);
      if (said === lines.join("\n")) return;
      said = lines.join("\n");
      words.replaceChildren(...lines.map((line) => h("p", {}, line)));
    },
    areas(item, view) {
      hasAreas = !!item.areas?.length && !!ctx.linker;
      show();
      if (hasAreas)
        over ??= AREAS.load().then(
          (areasOver) => areasOver(picture, ctx),
          (error: unknown) => {
            console.error("a picture is shown without its areas:", error);
            return undefined;
          },
        );
      void over?.then((areas) => areas?.update(item.areas, view));
    },
    stop() {
      sizes.disconnect();
      void over?.then((areas) => areas?.stop());
    },
  };
}
