// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * An SVG as an image (docs/protocol.md §5.3, docs/plan.md D126): as an image its scripts never run, and it
 * can reach nothing. Opened as a page of its own it would be a document of the site's origin, so its
 * address is taken back as soon as the image has read it (D244). Its `var(--pg-…)` and `currentColor` take the page's values where it is
 * shown (`data/svg.ts`), again when those change. A second image
 * has the values of paper, which are the light ones (D170): an image loads too late to be drawn again
 * as the page is printed. The sheet shows one of the two. Its own `<title>` names it, else the title
 * of its output, and a screen reader has the item's `text` after it (D185). One wider than its place has a button
 * for its full size (D236).
 */
import { addDefaultSheet } from "../../core/styles.ts";
import { themeSvg } from "../../data/svg.ts";
import { type SvgSize, svgSize, svgTitle } from "../../data/svg-title.ts";
import { h, set } from "../dom.ts";
import { tokenAt, watchTheme } from "../tokens.ts";
import { fullSize } from "./full-size.ts";
import type { ItemViewFactory } from "./types.ts";
import css from "./view-svg.css?raw";

const view: ItemViewFactory = (host, _first, ctx) => {
  addDefaultSheet(css);
  const img = h("img", {
    class: "pg-item pg-item-svg",
    part: "item-svg",
    alt: "",
    onload: () => {
      size.wide(measured && measured.width === undefined ? measured.box[0] : img.naturalWidth);
      read(img);
    },
    onerror: () => failed(img),
  });
  const size = fullSize(img, ctx);
  const paper = h("img", {
    class: "pg-item",
    part: "item-svg",
    alt: "",
    onload: () => read(paper),
    onerror: () => failed(paper),
  });
  // The values are read beside an image, so the one for paper has a parent of its own, with paper's.
  host.replaceChildren(...size.nodes, h("div", { class: "pg-svg-paper", hidden: true }, paper));
  let svg = "";
  /** The title it gives itself (D185). */
  let own = "";
  /** The size it gives itself: its place before the image has read it, so that nothing moves then. */
  let measured: SvgSize | undefined;
  const drawn = new Map<HTMLImageElement, { text: string; url: string; read?: true }>();
  /** The image has read its file, which it keeps: its address opens nothing from now on. */
  const read = (image: HTMLImageElement) => {
    const its = drawn.get(image);
    // A late event of the file before says nothing of this one.
    if (!its || image.currentSrc !== its.url) return;
    its.read = true;
    URL.revokeObjectURL(its.url);
  };
  const failed = (image: HTMLImageElement) => {
    const again = drawn.get(image)?.read;
    read(image);
    // A page that moved the image to another document made it read its file once more.
    if (!again) return;
    drawn.delete(image);
    draw();
  };
  /** Draws the images from the SVG with the page's values, when those or the SVG differ from what is drawn. */
  const draw = () => {
    for (const image of [img, paper]) {
      const token = image === img ? theme.token : (name: string) => tokenAt(image, name);
      const text = image.isConnected ? themeSvg(svg, token, getComputedStyle(image).color) : svg;
      const was = drawn.get(image);
      if (was?.text === text) continue;
      if (was) URL.revokeObjectURL(was.url);
      const url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
      drawn.set(image, { text, url });
      image.src = url;
    }
  };
  const theme = watchTheme(img, draw);
  return {
    update(item) {
      const text = String(item.data);
      const other = text !== svg;
      if (other) {
        svg = text;
        own = svgTitle(svg);
        measured = svgSize(svg);
        for (const image of [img, paper]) {
          set(image, "width", measured && (measured.width ?? "100%"));
          image.style.aspectRatio = measured ? `auto ${measured.box.join(" / ")}` : "";
        }
      }
      // The output's title follows the page's language (D205).
      for (const image of [img, paper]) {
        set(image, "alt", own || (ctx.title ?? ""));
        set(image, "lang", own ? item.lang : undefined);
      }
      size.say(ctx.translator(), item);
      size.areas(item, measured?.view);
      if (other) theme.look();
    },
    destroy() {
      theme.stop();
      size.stop();
      for (const { url } of drawn.values()) URL.revokeObjectURL(url);
      host.replaceChildren();
    },
  };
};

export default view;
