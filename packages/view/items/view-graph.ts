// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * A graph (docs/plan.md D14, D126), laid out by the host (`core/graph.ts`, which loads dagre
 * on the first graph) and drawn as SVG with classes. It shrinks to fit down to three quarters
 * of its size; a wider one scrolls in its own box (`pg-graph-wide`), so its labels stay
 * readable on a phone (D34), and is a tab stop while it does. To a screen reader that box is an image,
 * with a hidden list beside it: each node, and what its edges go to. Where nodes are buttons it is a
 * group, and the list describes them (D185). Its attributes draw it in the text's colour, as the file
 * that is saved (`graphSvg`); the sheet, which `unstyled` leaves out, sets the look's.
 */
import { classToken } from "../../data/items-html.ts";
import {
  edgeLines,
  edgePath,
  graphSvg,
  type Layout,
  layoutGraph,
  nodeLines,
} from "../../core/graph.ts";
import type { KindData } from "../../protocol/index.ts";
import { saveFile } from "../../core/save.ts";
import { addDefaultSheet } from "../../core/styles.ts";
import { buttonNames, h, s, set, setText } from "../dom.ts";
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
  const { anchor, lines } = nodeLines(n);
  return s(
    "g",
    { class: ["pg-graph-node", kindClass(n.kind)].filter(Boolean).join(" ") },
    s("rect", {
      x: n.x - n.width / 2,
      y: n.y - n.height / 2,
      width: n.width,
      height: n.height,
      rx: 4,
      fill: "none",
      stroke: "currentColor",
      "stroke-opacity": 0.4,
    }),
    ...lines.map(({ text, x, y }) =>
      s(
        "text",
        { x, y, "text-anchor": anchor, "dominant-baseline": "central", fill: "currentColor" },
        text,
      ),
    ),
  );
}

/**
 * The graph as a list: each node, and under it an arrow to each node its edges go to, by the first
 * line of its label. What `described` gives for a node, its button's description, is read there and hidden in the list.
 */
export function graphList(
  { nodes, edges }: Pick<Layout, "nodes" | "edges">,
  described: (index: number) => string | undefined = () => undefined,
): HTMLElement {
  const label = new Map(nodes.map((n) => [n.id, n.label.split(/\r?\n/)[0]]));
  // Each word is the package's: isolated, none turns the letters of another.
  const said = (text: string) => h("bdi", {}, text);
  return h(
    "ul",
    { class: "pg-sr" },
    ...nodes.map((n, index) => {
      const id = described(index);
      const to = edges
        .filter((e) => e.from === n.id)
        .map(({ to, label: word }) =>
          h("li", {}, "→ ", said(label.get(to) ?? to), ...(word ? [" ", said(word)] : [])),
        );
      return h("li", { hidden: !!id }, said(n.label), to.length > 0 && h("ul", { id }, ...to));
    }),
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
  const save = h("button", { type: "button", ...buttonNames("graph-save") });
  const box = h("div", { class: "pg-item pg-graph", part: "item-graph" });
  host.replaceChildren(loading);
  const observer = new ResizeObserver(([entry]) => {
    if (!entry) return;
    space = entry.contentRect.width;
    resize();
  });
  const named = () => ctx.translator()("graphLabel", { count: layout?.nodes.length ?? 0 });
  /** Wider than its place it scrolls, and takes the focus so that the arrow keys scroll it. */
  const resize = () => {
    const wide = !!layout && layout.width * 0.75 > space;
    box.classList.toggle("pg-graph-wide", wide);
    set(box, "tabindex", wide && 0);
  };

  save.addEventListener("click", (event) => {
    const laid = layout;
    // The file is one standalone SVG (`graphSvg`).
    if (laid) void saveFile(event, () => ({ name: "graph.svg", data: graphSvg(laid) }));
  });

  function draw(laid: Layout): void {
    layout = laid;
    links.clear();
    const edges = laid.edges.map((e) =>
      s(
        "g",
        { class: "pg-graph-edge" },
        s("path", {
          d: edgePath(e.points),
          fill: "none",
          stroke: "currentColor",
          "stroke-opacity": 0.6,
          "marker-end": `url(#${arrow})`,
        }),
        ...edgeLines(e).map(({ text, x, y }) => s("text", { x, y, fill: "currentColor" }, text)),
      ),
    );
    const described = (index: number) =>
      ctx.linker && laid.nodes[index]?.range ? `${arrow}-${index}` : undefined;
    const nodes = laid.nodes.map((n, index) => {
      const g = graphNode(n);
      links.add(g, n.range);
      const id = described(index);
      if (id && laid.edges.some((e) => e.from === n.id)) set(g, "aria-describedby", id);
      return g;
    });
    // An image has no parts to a screen reader: nodes that are buttons need a group.
    set(box, "role", laid.nodes.some((_, index) => described(index)) ? "group" : "img");
    set(box, "aria-label", named());
    box.replaceChildren(
      s(
        "svg",
        {
          class: "pg-item-graph",
          viewBox: `0 0 ${laid.width} ${laid.height}`,
          width: laid.width,
          height: laid.height,
          role: "none",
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
            s("path", {
              class: "pg-graph-arrow",
              d: "M0,0 L10,5 L0,10 z",
              fill: "currentColor",
              "fill-opacity": 0.6,
            }),
          ),
        ),
        ...edges,
        ...nodes,
      ),
    );
    resize();
    host.replaceChildren(save, box, graphList(laid, described));
    observer.disconnect();
    observer.observe(box);
  }

  return {
    update(item) {
      const t = ctx.translator();
      setText(loading, t("layingOutGraph"));
      setText(save, t("downloadSvg"));
      if (layout) set(box, "aria-label", named());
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
