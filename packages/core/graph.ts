/**
 * Graph items laid out by the host (docs/plan.md D14), so a language never
 * ships a layout engine. dagre (MIT) does layered and tree layouts and is
 * loaded on the first graph; `force` falls back to layered until a
 * language needs more. Sizes are estimated from the labels (a monospace
 * font), so this runs without a DOM. A line feed in a label starts a new line (D188): one line is
 * centred in its node, several start at its left, as code does. At most `MAX_LINES` are drawn (D194).
 *
 * Two things dagre does not do for us: its size leaves out edges routed
 * around the side (a rank-skipping edge can bend left of x = 0), so the
 * bounds are taken from everything drawn; and its self-loops come back as
 * points on one line, so a self-loop is drawn here, in the space dagre
 * keeps for it right of the node.
 */
import type { KindData, Range } from "../protocol/index.ts";

type GraphData = KindData<"application/vnd.playground.graph+json">;

export interface LaidOutNode {
  id: string;
  label: string;
  kind?: string;
  /** The part of the document the node stands for. */
  range?: Range;
  /** Centre. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LaidOutEdge {
  from: string;
  to: string;
  label?: string;
  points: { x: number; y: number }[];
}

export interface Layout {
  width: number;
  height: number;
  nodes: LaidOutNode[];
  edges: LaidOutEdge[];
}

const CHAR = 7.8;
const PAD = 12;
const HEIGHT = 28;
/** From one line of a label to the next. */
const LINE = 17;
const MARGIN = 8;

/** One line of a label where it is drawn: `y` is its middle in a node, its baseline at an edge. */
export interface LabelLine {
  text: string;
  x: number;
  y: number;
}

/** The lines of a label that are drawn: one element each, however many a server sends. */
const MAX_LINES = 50;

const linesOf = (label: string): string[] => {
  const lines = label.split(/\r?\n/, MAX_LINES + 1);
  return lines.length > MAX_LINES ? [...lines.slice(0, MAX_LINES - 1), "…"] : lines;
};
const sizeOf = (label: string) => {
  const lines = linesOf(label);
  return {
    width: lines.reduce((most, line) => Math.max(most, line.length), 0) * CHAR,
    rest: (lines.length - 1) * LINE,
  };
};

/** The lines of a node's label, from `x`: the node's middle for one line, the start of the text for several. */
export function nodeLines(n: LaidOutNode): { anchor: "middle" | "start"; lines: LabelLine[] } {
  const lines = linesOf(n.label);
  const anchor = lines.length > 1 ? "start" : "middle";
  const x = anchor === "start" ? n.x - n.width / 2 + PAD : n.x;
  const top = n.y - ((lines.length - 1) * LINE) / 2;
  return { anchor, lines: lines.map((text, i) => ({ text, x, y: top + i * LINE })) };
}

/** The lines of an edge's label, around the middle point of its path; none without a label. */
export function edgeLines(e: LaidOutEdge): LabelLine[] {
  const at = labelPoint(e.points);
  if (!e.label || !at) return [];
  const lines = linesOf(e.label);
  const top = at.y - ((lines.length - 1) * LINE) / 2;
  return lines.map((text, i) => ({ text, x: at.x, y: top + i * LINE }));
}

/** dagre, a chunk of its own, fetched with the first graph. */
const DAGRE = { load: () => import("@dagrejs/dagre").then((m) => m.default) };

export async function layoutGraph(data: GraphData): Promise<Layout> {
  const dagre = await DAGRE.load();
  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setGraph({
    rankdir: "TB",
    nodesep: 24,
    ranksep: data.layout === "tree" ? 32 : 40,
    marginx: MARGIN,
    marginy: MARGIN,
  });
  g.setDefaultEdgeLabel(() => ({}));
  // dagre keeps nodes in plain objects, where an id like `__proto__` breaks it: it gets
  // keys of our own. Of two nodes with one id, the first is the one edges meet.
  const keys = new Map<string, string>();
  data.nodes.forEach((n, i) => {
    if (!keys.has(n.id)) keys.set(n.id, `n${i}`);
    const { width, rest } = sizeOf(n.label);
    g.setNode(`n${i}`, { label: n.label, width: width + 2 * PAD, height: HEIGHT + rest });
  });
  data.edges.forEach((e, i) => {
    const from = keys.get(e.from);
    const to = keys.get(e.to);
    if (from === undefined || to === undefined) return;
    const size = e.label ? sizeOf(e.label) : undefined;
    g.setEdge(
      from,
      to,
      size ? { label: e.label, width: size.width, height: 14 + size.rest } : {},
      String(i),
    );
  });
  dagre.layout(g);
  const nodes: LaidOutNode[] = data.nodes.map((n, i) => {
    const laid = g.node(`n${i}`);
    return {
      id: n.id,
      label: n.label,
      ...(n.kind ? { kind: n.kind } : {}),
      ...(n.range ? { range: n.range } : {}),
      x: laid.x,
      y: laid.y,
      width: laid.width,
      height: laid.height,
    };
  });
  const edges: LaidOutEdge[] = [];
  data.edges.forEach((e, i) => {
    const from = keys.get(e.from);
    const to = keys.get(e.to);
    const laid =
      from === undefined || to === undefined
        ? undefined
        : g.edge({ v: from, w: to, name: String(i) });
    if (!laid) return;
    const self = e.from === e.to ? nodes[Number(from?.slice(1))] : undefined;
    edges.push({
      from: e.from,
      to: e.to,
      ...(e.label ? { label: e.label } : {}),
      points: self ? selfLoop(self) : (laid.points ?? []),
    });
  });
  return intoBox(nodes, edges);
}

/** A loop out of a node's right side and back, as a polyline. */
function selfLoop(n: LaidOutNode): { x: number; y: number }[] {
  const right = n.x + n.width / 2;
  const h = n.height / 4;
  return [
    { x: right, y: n.y - h },
    { x: right + 14, y: n.y - 2 * h },
    { x: right + 24, y: n.y },
    { x: right + 14, y: n.y + 2 * h },
    { x: right, y: n.y + h },
  ];
}

/** The edge label's anchor: the middle point of its path (text starts there). */
function labelPoint(points: readonly { x: number; y: number }[]) {
  return points[Math.floor(points.length / 2)];
}

/** Moves everything drawn (nodes, edges, labels) into the box `MARGIN` from the origin. */
function intoBox(nodes: LaidOutNode[], edges: LaidOutEdge[]): Layout {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const add = (x0: number, y0: number, x1: number, y1: number) => {
    minX = Math.min(minX, x0);
    minY = Math.min(minY, y0);
    maxX = Math.max(maxX, x1);
    maxY = Math.max(maxY, y1);
  };
  for (const n of nodes)
    add(n.x - n.width / 2, n.y - n.height / 2, n.x + n.width / 2, n.y + n.height / 2);
  for (const e of edges) {
    for (const p of e.points) add(p.x, p.y, p.x, p.y);
    for (const { text, x, y } of edgeLines(e)) add(x, y - 10, x + text.length * CHAR, y + 4);
  }
  if (minX > maxX) return { width: 2 * MARGIN, height: 2 * MARGIN, nodes, edges };
  const dx = MARGIN - minX;
  const dy = MARGIN - minY;
  return {
    width: maxX - minX + 2 * MARGIN,
    height: maxY - minY + 2 * MARGIN,
    nodes: nodes.map((n) => ({ ...n, x: n.x + dx, y: n.y + dy })),
    edges: edges.map((e) => ({
      ...e,
      points: e.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
    })),
  };
}

/** Characters XML 1.0 cannot hold: one in a label would make the whole SVG unreadable. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: the point of the check
const NOT_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;

const escapeXml = (text: string) =>
  text
    .replace(NOT_XML, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const num = (n: number) => String(Number(n.toFixed(1)));

/** An edge's path through its points. */
export function edgePath(points: readonly { x: number; y: number }[]): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${num(p.x)},${num(p.y)}`).join(" ");
}

/**
 * A laid-out graph as one SVG document that stands on its own (D37): the
 * geometry the UI draws, with presentation attributes instead of classes,
 * in `currentColor`. As markup in a page it takes the page's text colour;
 * as an `<img>` it is black on transparent.
 */
export function graphSvg(layout: Layout): string {
  const w = num(layout.width);
  const h = num(layout.height);
  const edges = layout.edges.map((e) => {
    const label = edgeLines(e)
      .map(
        ({ text, x, y }) =>
          `<text x="${num(x)}" y="${num(y)}" fill="currentColor" stroke="none">${escapeXml(text)}</text>`,
      )
      .join("");
    return `<g><path d="${edgePath(e.points)}" fill="none" stroke="currentColor" stroke-opacity="0.6" marker-end="url(#a)"/>${label}</g>`;
  });
  const nodes = layout.nodes.map((n) => {
    const { anchor, lines } = nodeLines(n);
    const label = lines.map(
      ({ text, x, y }) =>
        `<text x="${num(x)}" y="${num(y)}" text-anchor="${anchor}" dominant-baseline="central" fill="currentColor">${escapeXml(text)}</text>`,
    );
    return `<g><rect x="${num(n.x - n.width / 2)}" y="${num(n.y - n.height / 2)}" width="${num(n.width)}" height="${num(n.height)}" rx="4" fill="none" stroke="currentColor" stroke-opacity="0.4"/>${label.join("")}</g>`;
  });
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="ui-monospace, monospace" font-size="13" xml:space="preserve">` +
    `<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">` +
    `<path d="M0,0 L10,5 L0,10 z" fill="currentColor" fill-opacity="0.6"/></marker></defs>` +
    `${edges.join("")}${nodes.join("")}</svg>`
  );
}

const svgs = new WeakMap<object, Promise<string>>();

/** A graph item's data as a standalone SVG, laid out once per data object. */
export function graphDataSvg(data: GraphData): Promise<string> {
  let svg = svgs.get(data);
  if (!svg) {
    svg = layoutGraph(data).then(graphSvg);
    svgs.set(data, svg);
  }
  return svg;
}
