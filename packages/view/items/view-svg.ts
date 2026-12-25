// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * An SVG as an image (docs/protocol.md §5.3, docs/plan.md D126): its scripts never run, and it can
 * reach nothing. Its `var(--pg-…)` and `currentColor` take the page's values where it is
 * shown (`data/svg.ts`), again when those change. A second image
 * has the values of paper, which are the light ones (D170): an image loads too late to be drawn again
 * as the page is printed. The sheet shows one of the two. Its own `<title>` names it, else the title
 * of its output (D185). One wider than its place has a button for its full size (D236).
 */
import { addDefaultSheet } from "../../core/styles.ts";
import { themeSvg } from "../../data/svg.ts";
import { svgTitle, svgWidth } from "../../data/svg-title.ts";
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
    onload: () => size.wide(svgWidth(svg) ?? img.naturalWidth),
  });
  const size = fullSize(img);
  const paper = h("img", { class: "pg-item", part: "item-svg", alt: "" });
  // The values are read beside an image, so the one for paper has a parent of its own, with paper's.
  host.replaceChildren(...size.nodes, h("div", { class: "pg-svg-paper", hidden: true }, paper));
  let svg = "";
  /** The title it gives itself (D185). */
  let own = "";
  const drawn = new Map<HTMLImageElement, { text: string; url: string }>();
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
      }
      // The output's title follows the page's language (D205).
      for (const image of [img, paper]) set(image, "alt", own || (ctx.title ?? ""));
      size.say(ctx.translator());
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
