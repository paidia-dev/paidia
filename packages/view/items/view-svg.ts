// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * An SVG as an image (docs/protocol.md §5.3, docs/plan.md D126): its scripts never run, and it can
 * reach nothing. Its `var(--pg-…)` and `currentColor` take the page's values where it is
 * shown (`data/svg.ts`), again when the colour scheme or a theme attribute changes. A second image
 * has the values of paper, which are the light ones (D170): an image loads too late to be drawn again
 * as the page is printed. The sheet shows one of the two. Its own `<title>` names it, else the title
 * of its output (D185).
 */
import { svgTitle } from "../../data/svg-title.ts";
import { themeSvgFor } from "../tokens.ts";
import { h, set } from "../dom.ts";
import type { ItemViewFactory } from "./types.ts";

const view: ItemViewFactory = (host, _first, ctx) => {
  const img = h("img", { class: "pg-item pg-item-svg", part: "item-svg", alt: "" });
  const paper = h("img", { class: "pg-item", part: "item-svg", alt: "" });
  // The values are read beside an image, so the one for paper has a parent of its own, with paper's.
  host.replaceChildren(img, h("div", { class: "pg-svg-paper", hidden: true }, paper));
  let svg = "";
  const drawn = new Map<HTMLImageElement, { text: string; url: string }>();
  /** Draws the images from the SVG with the page's values, when those or the SVG differ from what is drawn. */
  const draw = () => {
    for (const image of [img, paper]) {
      const text = image.isConnected ? themeSvgFor(svg, image) : svg;
      const was = drawn.get(image);
      if (was?.text === text) continue;
      if (was) URL.revokeObjectURL(was.url);
      const url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
      drawn.set(image, { text, url });
      image.src = url;
    }
  };
  const scheme = matchMedia("(prefers-color-scheme: dark)");
  scheme.addEventListener("change", draw);
  // A site switches its theme with an attribute on an ancestor: the element, the page's root, or
  // one between.
  const observer = new MutationObserver(draw);
  const observe = () => {
    observer.disconnect();
    for (let node: Node | null = img; node; ) {
      if (node instanceof Element)
        observer.observe(node, {
          attributes: true,
          attributeFilter: ["class", "data-theme", "style"],
        });
      node = node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
    }
  };
  // An item drawn with its pane may not be in the page yet: look again once it is.
  let frame = 0;
  const settle = (tries: number) => {
    observe();
    draw();
    if (!img.isConnected && tries > 0) frame = requestAnimationFrame(() => settle(tries - 1));
  };
  return {
    update(item) {
      const text = String(item.data);
      if (text === svg) return;
      svg = text;
      const title = svgTitle(svg) || (ctx.title ?? "");
      for (const image of [img, paper]) set(image, "alt", title);
      cancelAnimationFrame(frame);
      settle(60);
    },
    destroy() {
      cancelAnimationFrame(frame);
      scheme.removeEventListener("change", draw);
      observer.disconnect();
      for (const { url } of drawn.values()) URL.revokeObjectURL(url);
      host.replaceChildren();
    },
  };
};

export default view;
