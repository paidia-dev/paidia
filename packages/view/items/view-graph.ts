// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * A graph (docs/plan.md D14, D126), laid out by the host (`core/graph.ts`, which loads dagre
 * on the first graph) and drawn as SVG with classes. It shrinks to fit down to three quarters
 * of its size; a wider one scrolls in its own box (`pg-graph-wide`), so its labels stay
 * readable on a phone (D34).
 */
import { classToken } from "../../data/items-html.ts";
import { edgePath, graphSvg, labelPoint, type Layout, layoutGraph } from "../../core/graph.ts";
import type { KindData } from "../../protocol/index.ts";
import { addDefaultSheet } from "../../core/styles.ts";
import { h, s, set, setText } from "../dom.ts";
import { createLinks } from "./links.ts";
import type { ItemViewFactory } from "./types.ts";
import css from "./view-graph.css?raw";

/** A worker's `kind` as at most one class token (D105): the item's data never adds a class. */
export function kindClass(kind: string | undefined): string | undefined {
  const token = kind ? classToken(kind) : "";
  return token ? `pg-kind-${token}` : undefined;
}

/** One node of the laid-out graph as SVG; its `kind` is at most one class token. */
export function graphNode(n: Layout["nodes"][number]): SVGGElement {
  return s(
    "g",
    { class: ["pg-graph-node", kindClass(n.kind)].filter(Boolean).join(" ") },
    s("rect", {
      x: n.x - n.width / 2,
      y: n.y - n.height / 2,
      width: n.width,
      height: n.height,
      rx: 4,
    }),
    s("text", { x: n.x, y: n.y, "text-anchor": "middle", "dominant-baseline": "central" }, n.label),
  );
}

let nextArrow = 0;

const view: ItemViewFactory = (host, _first, ctx) => {
  addDefaultSheet(css);
  const links = createLinks(ctx);
  /** Each graph has its own arrowhead: one id per page would end with the first graph shown. */
  const arrow = `pg-arrow-${++nextArrow}`;
  let shown: unknown;
  let linked = false;
  let layout: Layout | undefined;
  let space = Number.POSITIVE_INFINITY;
  let destroyed = false;
  const loading = h("p", { class: "pg-item pg-item-graph" });
  const save = h("button", { type: "button", class: "pg-graph-save", part: "graph-save" });
  const box = h("div", { class: "pg-item pg-graph", part: "item-graph" });
  host.replaceChildren(loading);
  const observer = new ResizeObserver(([entry]) => {
    if (!entry) return;
    space = entry.contentRect.width;
    box.classList.toggle("pg-graph-wide", wide());
  });
  const wide = () => (layout ? layout.width * 0.75 > space : false);

  save.addEventListener("click", () => {
    if (!layout) return;
    // The file is one standalone SVG (`graphSvg`).
    const url = URL.createObjectURL(new Blob([graphSvg(layout)], { type: "image/svg+xml" }));
    const a = h("a", { href: url, download: "graph.svg" });
    save.after(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  function draw(laid: Layout): void {
    layout = laid;
    links.clear();
    const t = ctx.translator;
    const edges = laid.edges.map((e) => {
      const at = e.label ? labelPoint(e.points) : undefined;
      return s(
        "g",
        { class: "pg-graph-edge" },
        s("path", { d: edgePath(e.points), "marker-end": `url(#${arrow})` }),
        e.label && at ? s("text", { x: at.x, y: at.y }, e.label) : null,
      );
    });
    const nodes = laid.nodes.map((n) => {
      const g = graphNode(n);
      links.add(g, n.range);
      return g;
    });
    box.replaceChildren(
      s(
        "svg",
        {
          class: "pg-item-graph",
          viewBox: `0 0 ${laid.width} ${laid.height}`,
          width: laid.width,
          height: laid.height,
          role: "img",
          "aria-label": t("graphLabel", { count: laid.nodes.length }),
        },
        s(
          "defs",
          {},
          s(
            "marker",
            {
              id: arrow,
              viewBox: "0 0 10 10",
              refX: 9,
              refY: 5,
              markerWidth: 6,
              markerHeight: 6,
              orient: "auto-start-reverse",
            },
            s("path", { class: "pg-graph-arrow", d: "M0,0 L10,5 L0,10 z" }),
          ),
        ),
        ...edges,
        ...nodes,
      ),
    );
    box.classList.toggle("pg-graph-wide", wide());
    if (!box.parentNode) host.replaceChildren(save, box);
    observer.disconnect();
    observer.observe(box);
  }

  return {
    update(item) {
      const t = ctx.translator;
      setText(loading, t("layingOutGraph"));
      setText(save, t("downloadSvg"));
      const picture = box.firstElementChild;
      if (layout && picture)
        set(picture, "aria-label", t("graphLabel", { count: layout.nodes.length }));
      if (item.data !== shown) {
        shown = item.data;
        linked = !!ctx.linker;
        const data = item.data as KindData<"application/vnd.playground.graph+json">;
        void layoutGraph(data).then(
          (laid) => {
            if (!destroyed && shown === data) draw(laid);
          },
          () => {},
        );
      } else if (layout && linked !== !!ctx.linker) {
        // The links came or went: draw the same layout again.
        linked = !!ctx.linker;
        draw(layout);
      }
      links.refresh();
    },
    destroy() {
      destroyed = true;
      observer.disconnect();
      host.replaceChildren();
    },
  };
};

export default view;
