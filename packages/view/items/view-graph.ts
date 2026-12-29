// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * A graph (docs/plan.md D14, D126), laid out by the host (`core/graph.ts`, which loads dagre
 * on the first graph) and drawn as SVG with classes. The whole picture grows with the text around it
 * (D241). It shrinks to fit down to three quarters
 * of its size; a wider one scrolls in its own box (`pg-graph-wide`), so its labels stay
 * readable on a phone (D34), opens at its first node, and is a tab stop while it does. To a screen reader that box is an image,
 * with a hidden list beside it: each node, and what its edges go to. What stands out has a line twice as wide and
 * bold words, in the picture and in the list. Where nodes are buttons it is a
 * group, and the list describes them (D185). A graph too large to lay out is that list, in sight, under
 * a sentence that says so. Its attributes draw the picture in the text's colour, as the file
 * that is saved (`graphSvg`); the sheet, which `unstyled` leaves out, sets the look's.
 */
import { classToken } from "../../data/items-html.ts";
import {
  ARROWS,
  edgeLines,
  edgePath,
  FONT_SIZE,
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
import type { ItemView, ItemViewFactory } from "./types.ts";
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
    {
      class: ["pg-graph-node", kindClass(n.kind), n.strong && "pg-graph-strong"]
        .filter(Boolean)
        .join(" "),
    },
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
        {
          x,
          y,
          "text-anchor": anchor,
          "dominant-baseline": "central",
          "unicode-bidi": "plaintext",
          fill: "currentColor",
        },
        text,
      ),
    ),
  );
}

/** What the list needs of a graph: one laid out, or the item's data. */
type ListedGraph = {
  nodes: readonly { id: string; label: string; strong?: boolean }[];
  edges: readonly { from: string; to: string; label?: string; strong?: boolean }[];
};

/**
 * The graph as a list: each node, and under it an arrow to each node its edges go to, by the first
 * line of its label. Of an `undirected` one each node has all that it is joined with, so an edge is told at both of its
 * ends. What `described` gives for a node, its button's description, is read there and hidden in the list.
 */
export function graphList(
  { nodes, edges }: ListedGraph,
  undirected = false,
  described: (index: number) => string | undefined = () => undefined,
): HTMLElement {
  const label = new Map(nodes.map((n) => [n.id, n.label.split(/\r?\n/, 1)[0]]));
  const from = new Map<string, ListedGraph["edges"][number][]>();
  const add = (e: ListedGraph["edges"][number]) => {
    const same = from.get(e.from);
    if (same) same.push(e);
    else from.set(e.from, [e]);
  };
  for (const e of edges) {
    add(e);
    if (undirected && e.from !== e.to) add({ ...e, from: e.to, to: e.from });
  }
  // Each word is the package's: isolated, none turns the letters of another.
  const said = (text: string, strong?: boolean) =>
    h("bdi", {}, strong ? h("strong", {}, text) : text);
  return h(
    "ul",
    // From the left on every page, as the picture: the arrow would point away from its node.
    { dir: "ltr" },
    ...nodes.map((n, index) => {
      const id = described(index);
      const to = (from.get(n.id) ?? []).map(({ to, label: word, strong }) =>
        h(
          "li",
          {},
          undirected ? "— " : "→ ",
          said(label.get(to) ?? to, strong),
          ...(word ? [" ", said(word, strong)] : []),
        ),
      );
      return h(
        "li",
        { hidden: !!id },
        said(n.label, n.strong),
        to.length > 0 && h("ul", { id }, ...to),
      );
    }),
  );
}

let nextArrow = 0;

const view: ItemViewFactory = async (host, first, ctx) => {
  addDefaultSheet(css);
  const links = createLinks(ctx);
  /** Each graph has its own arrowheads: one id per page would end with the first graph shown. */
  const arrow = `pg-arrow-${++nextArrow}`;
  const headOf = (strong?: boolean) => (strong ? `${arrow}-strong` : arrow);
  let shown: unknown;
  let lang: string | undefined;
  let linked = false;
  let layout: Layout | undefined;
  let svg: SVGSVGElement | undefined;
  let space = Number.POSITIVE_INFINITY;
  let destroyed = false;
  const loading = h("p", { class: "pg-item pg-item-graph" });
  const save = h("button", { type: "button", ...buttonNames("graph-save") });
  const box = h("div", { class: "pg-item pg-graph", part: "item-graph" });
  /** In place of the picture of a graph that is too large. */
  const tooLarge = h("p", {});
  host.replaceChildren(loading);
  /** As wide as 1em of the picture's text: it grows with it, where a picture that shrank to fit its box does not. */
  const em = h("span", { class: "pg-graph-em" });
  const observer = new ResizeObserver((entries) => {
    space = entries.find((entry) => entry.target === box)?.contentRect.width ?? space;
    resize();
  });
  const named = () => ctx.translator()("graphLabel", { count: layout?.nodes.length ?? 0 });
  /**
   * Wider than its place it scrolls, and takes the focus so that the arrow keys scroll it. Out of the document, as
   * for a moment while its playground leaves the page, it has no size, and Chromium throws when asked for one:
   * the observer calls again if it comes back.
   */
  const resize = () => {
    if (!svg?.isConnected) return;
    const wide = svg.width.baseVal.value * 0.75 > space;
    if (wide === box.classList.contains("pg-graph-wide")) return;
    box.classList.toggle("pg-graph-wide", wide);
    set(box, "tabindex", wide && 0);
    // It opens where the graph begins, at its first node from the top: a corner may be empty.
    const { nodes = [], width = 1 } = layout ?? {};
    const top = nodes.reduce<Layout["nodes"][number] | undefined>(
      (best, node) => (best && best.y - best.height / 2 <= node.y - node.height / 2 ? best : node),
      undefined,
    );
    if (wide && top)
      box.scrollLeft = (top.x / width) * svg.getBoundingClientRect().width - box.clientWidth / 2;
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
        { class: e.strong ? "pg-graph-edge pg-graph-strong" : "pg-graph-edge" },
        s("path", {
          d: edgePath(e.points),
          fill: "none",
          stroke: "currentColor",
          "stroke-opacity": 0.6,
          "marker-end": laid.undirected ? undefined : `url(#${headOf(e.strong)})`,
        }),
        ...edgeLines(e).map(({ text, x, y }) =>
          s(
            "text",
            {
              x,
              y,
              "dominant-baseline": "central",
              "unicode-bidi": "plaintext",
              fill: "currentColor",
            },
            text,
          ),
        ),
      ),
    );
    const described = (index: number) =>
      ctx.linker && laid.nodes[index]?.range ? `${arrow}-${index}` : undefined;
    const starts = new Set(
      laid.edges.flatMap((e) => (laid.undirected ? [e.from, e.to] : [e.from])),
    );
    const nodes = laid.nodes.map((n, index) => {
      const g = graphNode(n);
      links.add(g, n.range);
      const id = described(index);
      if (id && starts.has(n.id)) set(g, "aria-describedby", id);
      // Firefox scrolls to no part of an SVG that takes the focus, and of a group (`g`) to the whole picture:
      // so to the node's box. A press of the mouse moves nothing.
      if (id)
        g.addEventListener("focus", () => {
          if (g.matches(":focus-visible"))
            g.querySelector("rect")?.scrollIntoView({ block: "nearest", inline: "nearest" });
        });
      return g;
    });
    // An image has no parts to a screen reader: nodes that are buttons need a group.
    set(box, "role", laid.nodes.some((_, index) => described(index)) ? "group" : "img");
    set(box, "aria-label", named());
    // In the size of the text around it: the labels are `FONT_SIZE` of the picture's own units, and so is 1em.
    svg = s(
      "svg",
      {
        class: "pg-item-graph",
        viewBox: `0 0 ${laid.width} ${laid.height}`,
        width: `${laid.width / FONT_SIZE}em`,
        height: `${laid.height / FONT_SIZE}em`,
        direction: "ltr",
        role: "none",
        lang,
      },
      s(
        "defs",
        {},
        ...ARROWS.map(({ strong, size, opacity }) =>
          s(
            "marker",
            {
              id: headOf(strong),
              viewBox: "0 0 10 10",
              refX: 9,
              refY: 5,
              markerWidth: size,
              markerHeight: size,
              orient: "auto-start-reverse",
            },
            s("path", {
              class: strong ? "pg-graph-arrow pg-graph-strong" : "pg-graph-arrow",
              d: "M0,0 L10,5 L0,10 z",
              fill: "currentColor",
              "fill-opacity": opacity,
            }),
          ),
        ),
      ),
      s("g", { "font-size": FONT_SIZE }, ...edges, ...nodes),
    );
    box.replaceChildren(svg, em);
    const list = graphList(laid, laid.undirected, described);
    list.classList.add("pg-sr");
    set(list, "lang", lang);
    host.replaceChildren(h("div", { class: "pg-graph-frame" }, save, box), list);
    resize();
    observer.disconnect();
    observer.observe(box);
    observer.observe(em);
  }

  function list(data: KindData<"application/vnd.playground.graph+json">): void {
    layout = undefined;
    links.clear();
    observer.disconnect();
    const nodes = graphList(data, data.directed === false);
    set(nodes, "lang", lang);
    host.replaceChildren(
      h("div", { class: "pg-item pg-graph-list", part: "item-graph" }, tooLarge, nodes),
    );
  }

  /** Until the graph shown last is laid out. */
  let laying: Promise<void> | undefined;
  const graph: ItemView = {
    update(item) {
      const t = ctx.translator();
      setText(loading, t("layingOutGraph"));
      setText(save, t("downloadSvg"));
      setText(tooLarge, t("graphTooLarge"));
      if (layout) set(box, "aria-label", named());
      if (item.data !== shown) {
        shown = item.data;
        lang = item.lang;
        linked = !!ctx.linker;
        const data = item.data as KindData<"application/vnd.playground.graph+json">;
        laying = layoutGraph(data).then(
          (laid) => {
            if (destroyed || shown !== data) return;
            if (laid) draw(laid);
            else list(data);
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
  // The view is there once its first graph is: until then the pane keeps the page's own copy (D86).
  graph.update(first);
  await laying;
  return graph;
};

export default view;
