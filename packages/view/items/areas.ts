// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * The areas of a picture (docs/protocol.md §5.3, docs/plan.md D268): a button without a look of its own over each
 * part that shows a part of the document. The picture itself stays an image that nothing here reads. Each links
 * to its ranges as a part of any item does (`links.ts`), and to the place of the cursor in the code too, so
 * that a language need not draw its picture again to show where the reader is.
 *
 * - They lie over the drawing as it is now, whatever a sheet or its full size (D236) makes of it. What is
 *   outside the picture is cut off, and of two that overlap the smaller is on top.
 * - None can be pressed outside the item, where a sheet lets the picture reach over the page.
 * - They are one tab stop: the arrow keys move between them in the order they are given, Home and End go to the
 *   first and the last, as with tags. The box around them is their group (`full-size.ts`).
 * - The label is the name of each, and the browser's tooltip at the pointer, as with the view's buttons.
 * - Without a playground to link to there are none.
 */
import { addDefaultSheet } from "../../core/styles.ts";
import { type Box, shareOf } from "../../data/areas.ts";
import { oneLine } from "../../data/one-line.ts";
import type { PictureArea } from "../../protocol/index.ts";
import { h, set } from "../dom.ts";
import css from "./areas.css?raw";
import { createLinks } from "./links.ts";
import type { ItemCtx } from "./types.ts";

const NONE: readonly PictureArea[] = [];

export interface Areas {
  /** Shows `areas`, in the units of `view` (none without one), and what is linked and marked now. */
  update(areas: readonly PictureArea[] | undefined, view: Box | undefined): void;
  stop(): void;
}

export function areasOver(
  picture: HTMLImageElement,
  ctx: Pick<ItemCtx, "linker" | "stale">,
): Areas {
  addDefaultSheet(css);
  // What a part of an output links comes first: the cursor may rest anywhere while a sound plays. After an edit
  // the places of the document are not those of the code.
  const links = createLinks(ctx, (linker) =>
    ctx.stale || linker?.linked?.().length ? undefined : linker?.pointed?.(),
  );
  let areas: HTMLElement[] = [];
  let shown = NONE;
  let units: Box = [0, 0, 0, 0];

  /** Makes `area` the one in the tab order. */
  const enter = (area: HTMLElement | undefined) => {
    for (const other of areas) set(other, "tabindex", other === area ? 0 : -1);
  };
  const over = h("div", {
    class: "pg-areas",
    onfocusin: (event: FocusEvent) => enter(event.target as HTMLElement),
    onkeydown: (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const at = areas.indexOf(event.target as HTMLElement);
      const to = {
        ArrowRight: at + 1,
        ArrowDown: at + 1,
        ArrowLeft: at - 1,
        ArrowUp: at - 1,
        Home: 0,
        End: areas.length - 1,
      }[event.key];
      if (to === undefined) return;
      event.preventDefault();
      areas[to]?.focus();
    },
  });

  /** Lays them over the drawing: as large as fits inside the picture's padding, and in the middle of that. */
  const lay = () => {
    const look = getComputedStyle(picture);
    const pad = (side: "Top" | "Right" | "Bottom" | "Left") =>
      Number.parseFloat(look[`padding${side}`]);
    const across = picture.clientWidth - pad("Left") - pad("Right");
    const down = picture.clientHeight - pad("Top") - pad("Bottom");
    const ratio = units[2] / units[3];
    const width = Math.min(across, down * ratio || 0);
    const height = Math.min(down, across / ratio || 0);
    const left = picture.offsetLeft + picture.clientLeft + pad("Left") + (across - width) / 2;
    const top = picture.offsetTop + picture.clientTop + pad("Top") + (down - height) / 2;
    const [x, y] = place.offsetParent === item ? [0, 0] : [item.offsetLeft, item.offsetTop];
    const right = left + width - x - item.offsetWidth;
    const bottom = top + height - y - item.offsetHeight;
    // A box that scrolls cuts its sides itself. Where nothing is cut there is room for the line around an area.
    const scrolls = getComputedStyle(box).overflowX !== "visible";
    const cut = [y - top, right, bottom, x - left].map((beyond, i) =>
      beyond > 1 && !(scrolls && i % 2) ? `${beyond}px` : "-1rem",
    );
    over.style.clipPath = `inset(${cut.join(" ")})`;
    over.style.left = `${left - place.offsetLeft}px`;
    over.style.top = `${top - place.offsetTop}px`;
    over.style.width = `${width}px`;
    over.style.height = `${height}px`;
  };
  const sizes = new ResizeObserver(lay);

  const draw = () => {
    links.clear();
    const placed = shown.flatMap(({ box, label, ranges }) => {
      const share = shareOf(box, units);
      if (!share) return [];
      const words = oneLine(label);
      const area = h("div", { class: "pg-area", part: "area", title: words, "aria-label": words });
      const [left, top, width, height] = share.map((part) => `${part * 100}%`);
      const sides = { left, top, width, height };
      Object.assign(area.style, { position: "absolute", pointerEvents: "auto", ...sides });
      links.add(area, ranges);
      return [{ area, size: share[2] * share[3] }];
    });
    areas = placed.map(({ area }) => area);
    for (const [i, { area }] of placed.toSorted((a, b) => b.size - a.size).entries())
      area.style.zIndex = `${i}`;
    enter(areas[0]);
    over.replaceChildren(...areas);
    lay();
  };

  // Where they lie and that they can be pressed is no matter of a look, which a page may drop (`unstyled`).
  Object.assign(over.style, { position: "absolute", isolation: "isolate", pointerEvents: "none" });
  // They hang on a line of no height below the picture: were its box positioned, the picture would lie over the page.
  const place = h("div", {}, over);
  place.style.position = "relative";
  const box = picture.parentElement as HTMLElement;
  box.append(place);
  const item = box.closest<HTMLElement>(".pg-item-frame") ?? box;
  // However a sheet fits a picture in its box, `lay` knows where this one is.
  Object.assign(picture.style, { objectFit: "contain", objectPosition: "50% 50%" });
  for (const element of [picture, box, item]) sizes.observe(element);

  return {
    update(given, view = [0, 0, 0, 0]) {
      const now = (ctx.linker && given) || NONE;
      if (now !== shown || `${view}` !== `${units}`) {
        shown = now;
        units = view;
        draw();
      }
      links.refresh();
    },
    stop: () => sizes.disconnect(),
  };
}
