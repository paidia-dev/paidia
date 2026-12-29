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
 *
 * dagre runs on the page's own thread, where nothing can end it: a graph over `MAX_GRAPH_SIZE` is
 * not laid out (D241).
 */
import type { Graph } from "@dagrejs/dagre";
import type { KindData, Range } from "../protocol/index.ts";

type GraphData = KindData<"application/vnd.playground.graph+json">;

export interface LaidOutNode {
  id: string;
  label: string;
  kind?: string;
  /** The part of the document the node stands for. */
  range?: Range;
  /** Drawn so that it stands out. */
  strong?: boolean;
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
  /** Drawn so that it stands out. */
  strong?: boolean;
  points: { x: number; y: number }[];
}

export interface Layout {
  width: number;
  height: number;
  nodes: LaidOutNode[];
  edges: LaidOutEdge[];
  /** Its edges have no arrows. */
  undirected?: true;
}

/** The size of a label's letters, in the picture's own units; `CHAR` is how wide one is. */
export const FONT_SIZE = 13;
const CHAR = 7.8;
const PAD = 12;
const HEIGHT = 28;
/** From one line of a label to the next. */
const LINE = 17;
const MARGIN = 8;

/** One line of a label where it is drawn: `y` is its middle. */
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

/** From an edge to its label. dagre keeps 10 free there. */
const GAP = 7;

/**
 * The lines of an edge's label, right of the middle point of its path; none without a label. Where the line
 * comes from the right or leaves to it, it would cross the words: they stand below it or above it, and where it does
 * both, farther from its corner.
 */
export function edgeLines(e: LaidOutEdge): LabelLine[] {
  const middle = Math.floor(e.points.length / 2);
  const corner = cornerOf(e.points, middle);
  if (!e.label || !corner) return [];
  const lines = linesOf(e.label);
  const half = ((lines.length - 1) * LINE) / 2;
  const { at } = corner;
  const clear = (to: Point | undefined) => {
    if (!to || to.x <= at.x + 1) return 0;
    const needed = half + GAP - (GAP * Math.abs(to.y - at.y)) / (to.x - at.x);
    // Above and below a label dagre keeps 20 free, half of the way between two levels.
    return Math.min(Math.max(needed, 0), LINE);
  };
  const down = clear(e.points[middle - 1]);
  const up = clear(e.points[middle + 1]);
  const x = at.x + (down && up ? 2 : 1) * GAP;
  const top = at.y - half + down - up;
  return lines.map((text, i) => ({ text, x, y: top + i * LINE }));
}

/**
 * The largest graph that is laid out, in nodes, edges and the levels that the edges cross, all together.
 * An edge gets a point at each level it crosses, so a few hundred edges along a chain cost as much
 * as thousands between neighbours. How long the largest take is in D241.
 */
export const MAX_GRAPH_SIZE = 5000;

/**
 * Up to this size dagre chooses the levels, and moves nodes between them until the edges are as short as
 * they can be. That takes time in proportion to the square of the graph: past it, dagre gets the
 * levels of `levelsOf`.
 */
const MAX_SHORTENED = 1000;

type Ends = readonly (readonly [number, number])[];

/**
 * The level of each node, 0 at the top, with every edge from one level to another and short: in a tree each
 * crosses one. Cycles are cut where dagre cuts them (a walk in depth, from the nodes that no edge goes
 * to), so dagre can draw the graph on these levels.
 */
function levelsOf(nodes: number, edges: Ends): number[] {
  return tightened(heights(nodes, edges), edges);
}

/** How far each node is above the lowest it leads to. An edge that closes a cycle leads nowhere. */
function heights(nodes: number, edges: Ends): number[] {
  const out: number[][] = Array.from({ length: nodes }, () => []);
  const entered = new Set<number>();
  for (const [from, to] of edges) {
    if (from === to) continue;
    out[from]?.push(to);
    entered.add(to);
  }
  const height: number[] = Array(nodes).fill(-1);
  const begun = new Set<number>();
  const walk = (start: number) => {
    if (begun.has(start)) return;
    begun.add(start);
    // Not a function that calls itself: a chain is as deep as it is long.
    const path = [{ node: start, next: 0, height: 0 }];
    for (let at = path.at(-1); at; at = path.at(-1)) {
      const to = out[at.node]?.[at.next];
      if (to === undefined) {
        height[at.node] = at.height;
        path.pop();
      } else if (begun.has(to)) {
        at.next++;
        // A node still on the path has no height yet: the edge closes a cycle.
        at.height = Math.max(at.height, (height[to] ?? -1) + 1);
      } else {
        begun.add(to);
        path.push({ node: to, next: 0, height: 0 });
      }
    }
  };
  for (let i = 0; i < nodes; i++) if (!entered.has(i)) walk(i);
  for (let i = 0; i < nodes; i++) walk(i);
  return height;
}

/**
 * Levels from heights, with the edges shortened as dagre's `tight-tree` does it: from one node, all that
 * edges of one level join move together until the shortest edge that leaves them is one level too.
 * dagre's own takes seconds for a deep graph of this size, this one milliseconds.
 */
function tightened(height: readonly number[], edges: Ends): number[] {
  const level = height.map((h) => -h);
  const near: number[][] = level.map(() => []);
  for (const [from, to] of edges) {
    if (from === to) continue;
    near[from]?.push(to);
    near[to]?.push(from);
  }
  const joined: boolean[] = Array(level.length).fill(false);
  for (let start = 0; start < level.length; start++) {
    if (joined[start]) continue;
    joined[start] = true;
    const part = [start];
    for (;;) {
      // `part` grows while it is read.
      for (const at of part)
        for (const to of near[at] ?? [])
          if (!joined[to] && Math.abs((level[to] ?? 0) - (level[at] ?? 0)) === 1) {
            joined[to] = true;
            part.push(to);
          }
      let shortest = Number.POSITIVE_INFINITY;
      for (const at of part)
        for (const to of near[at] ?? []) {
          const down = (level[to] ?? 0) - (level[at] ?? 0);
          if (!joined[to] && Math.abs(down) < Math.abs(shortest)) shortest = down;
        }
      if (shortest === Number.POSITIVE_INFINITY) break;
      for (const at of part) level[at] = (level[at] ?? 0) + shortest - Math.sign(shortest);
    }
    const top = part.reduce(
      (least, at) => Math.min(least, level[at] ?? 0),
      Number.POSITIVE_INFINITY,
    );
    for (const at of part) level[at] = (level[at] ?? 0) - top;
  }
  return level;
}

/** dagre, a chunk of its own, fetched with the first graph. */
const DAGRE = { load: () => import("@dagrejs/dagre").then((m) => m.default) };

/** The graph laid out; undefined for one over `MAX_GRAPH_SIZE`. */
export async function layoutGraph(data: GraphData): Promise<Layout | undefined> {
  // Before anything that takes time in proportion to the graph.
  if (data.nodes.length + data.edges.length > MAX_GRAPH_SIZE) return undefined;
  // Of two nodes with one id, the first is the one edges meet.
  const index = new Map<string, number>();
  data.nodes.forEach((n, i) => {
    if (!index.has(n.id)) index.set(n.id, i);
  });
  const ends = data.edges.map((e) => {
    const from = index.get(e.from);
    const to = index.get(e.to);
    return from === undefined || to === undefined ? undefined : ([from, to] as const);
  });
  const drawn = ends.filter((e) => e !== undefined);
  const levels = levelsOf(data.nodes.length, drawn);
  const crossed = drawn.reduce(
    (sum, [from, to]) => sum + Math.abs((levels[from] ?? 0) - (levels[to] ?? 0)),
    0,
  );
  const size = data.nodes.length + data.edges.length + crossed;
  if (size > MAX_GRAPH_SIZE) return undefined;
  const dagre = await DAGRE.load();
  // dagre keeps nodes in plain objects, where an id like `__proto__` breaks it: it gets keys of our own.
  const key = (i: number) => `n${i}`;
  // Two of dagre's ranks are one level: between them it keeps the place of an edge's label. A node of its
  // own, which it takes out again, needs a rank too.
  const givenLevels = (ranked: Graph<unknown, { rank?: number }>) => {
    for (const v of ranked.nodes()) ranked.node(v).rank = 0;
    levels.forEach((level, i) => {
      ranked.node(key(i)).rank = 2 * level;
    });
  };
  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setGraph({
    rankdir: "TB",
    nodesep: 24,
    ranksep: data.layout === "tree" ? 32 : 40,
    marginx: MARGIN,
    marginy: MARGIN,
    ranker: size > MAX_SHORTENED ? givenLevels : "network-simplex",
  });
  g.setDefaultEdgeLabel(() => ({}));
  data.nodes.forEach((n, i) => {
    const { width, rest } = sizeOf(n.label);
    g.setNode(key(i), { label: n.label, width: width + 2 * PAD, height: HEIGHT + rest });
  });
  data.edges.forEach((e, i) => {
    const at = ends[i];
    if (!at) return;
    const size = e.label ? sizeOf(e.label) : undefined;
    g.setEdge(
      key(at[0]),
      key(at[1]),
      size ? { label: e.label, width: size.width, height: 14 + size.rest } : {},
      String(i),
    );
  });
  // In a tree the children stand in the order of their edges, as in `f x`, and no two lines cross. In any other graph
  // dagre looks for the order with the fewest crossings, which may be the reverse.
  const isForest =
    new Set(drawn.map(([, to]) => to)).size === drawn.length &&
    drawn.every(([from, to]) => (levels[from] ?? 0) < (levels[to] ?? 0));
  dagre.layout(g, { disableOptimalOrderHeuristic: isForest });
  const nodes: LaidOutNode[] = data.nodes.map((n, i) => {
    const laid = g.node(key(i));
    return {
      id: n.id,
      label: n.label,
      ...(n.kind ? { kind: n.kind } : {}),
      ...(n.range ? { range: n.range } : {}),
      ...(n.strong ? { strong: n.strong } : {}),
      x: laid.x,
      y: laid.y,
      width: laid.width,
      height: laid.height,
    };
  });
  const edges: LaidOutEdge[] = [];
  data.edges.forEach((e, i) => {
    const at = ends[i];
    const laid = at && g.edge({ v: key(at[0]), w: key(at[1]), name: String(i) });
    if (!laid) return;
    const self = at[0] === at[1] ? nodes[at[0]] : undefined;
    edges.push({
      from: e.from,
      to: e.to,
      ...(e.label ? { label: e.label } : {}),
      ...(e.strong ? { strong: e.strong } : {}),
      points: self ? selfLoop(self) : (laid.points ?? []),
    });
  });
  return { ...intoBox(nodes, edges), ...(data.directed === false ? { undirected: true } : {}) };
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

type Point = { x: number; y: number };

/** How far from a corner of an edge its curve begins, at most: half of the way to the next corner. */
const ROUND = 24;

/** Where the curve around a point of an edge begins and ends, and the middle (`at`) of what is drawn there. */
function cornerOf(points: readonly Point[], i: number) {
  const p = points[i];
  if (!p) return undefined;
  const toward = (q: Point | undefined): Point => {
    const far = q ? Math.hypot(q.x - p.x, q.y - p.y) : 0;
    if (!q || far === 0) return p;
    const part = Math.min(ROUND / far, 0.5);
    return { x: p.x + (q.x - p.x) * part, y: p.y + (q.y - p.y) * part };
  };
  const from = toward(points[i - 1]);
  const to = toward(points[i + 1]);
  const at = { x: (from.x + 2 * p.x + to.x) / 4, y: (from.y + 2 * p.y + to.y) / 4 };
  return { from, p, to, at };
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
    for (const { text, x, y } of edgeLines(e))
      add(x, y - LINE / 2, x + text.length * CHAR, y + LINE / 2);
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

/**
 * The two arrowheads of a picture, for its edges and for the strong ones among them: `size` in widths of the
 * line, which is twice as wide in a strong edge.
 */
export const ARROWS = [
  { strong: false, size: 6, opacity: 0.6 },
  { strong: true, size: 4, opacity: 1 },
] as const;

/** An edge's path along its points, round at each corner. */
export function edgePath(points: readonly Point[]): string {
  const said = ({ x, y }: Point) => `${num(x)},${num(y)}`;
  return points
    .map((p, i) => {
      const corner = i > 0 && i < points.length - 1 && cornerOf(points, i);
      if (corner) return `L${said(corner.from)} Q${said(p)} ${said(corner.to)}`;
      return `${i === 0 ? "M" : "L"}${said(p)}`;
    })
    .join(" ");
}

/** The words of what stands out in the file. */
const BOLD = ' font-weight="700"';

/**
 * A laid-out graph as one SVG document that stands on its own (D37): the
 * geometry the UI draws, with presentation attributes instead of classes,
 * in `currentColor`. As markup in a page it takes the page's text colour;
 * as an `<img>` it is black on transparent. A page that reads from the right moves nothing in it,
 * and each line of a label reads in the direction of its first letter.
 */
export function graphSvg(layout: Layout): string {
  const w = num(layout.width);
  const h = num(layout.height);
  const edges = layout.edges.map((e) => {
    const label = edgeLines(e)
      .map(
        ({ text, x, y }) =>
          `<text x="${num(x)}" y="${num(y)}" dominant-baseline="central" unicode-bidi="plaintext" fill="currentColor" stroke="none">${escapeXml(text)}</text>`,
      )
      .join("");
    const line = e.strong ? ' stroke-width="2"' : ' stroke-opacity="0.6"';
    const arrow = layout.undirected ? "" : ` marker-end="url(#${e.strong ? "b" : "a"})"`;
    return `<g${e.strong ? BOLD : ""}><path d="${edgePath(e.points)}" fill="none" stroke="currentColor"${line}${arrow}/>${label}</g>`;
  });
  const nodes = layout.nodes.map((n) => {
    const { anchor, lines } = nodeLines(n);
    const label = lines.map(
      ({ text, x, y }) =>
        `<text x="${num(x)}" y="${num(y)}" text-anchor="${anchor}" dominant-baseline="central" unicode-bidi="plaintext" fill="currentColor">${escapeXml(text)}</text>`,
    );
    const line = n.strong ? ' stroke-width="2"' : ' stroke-opacity="0.4"';
    return `<g${n.strong ? BOLD : ""}><rect x="${num(n.x - n.width / 2)}" y="${num(n.y - n.height / 2)}" width="${num(n.width)}" height="${num(n.height)}" rx="4" fill="none" stroke="currentColor"${line}/>${label.join("")}</g>`;
  });
  const arrows = ARROWS.map(
    ({ strong, size, opacity }) =>
      `<marker id="${strong ? "b" : "a"}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="${size}" markerHeight="${size}" orient="auto-start-reverse">` +
      `<path d="M0,0 L10,5 L0,10 z" fill="currentColor" fill-opacity="${opacity}"/></marker>`,
  );
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="ui-monospace, monospace" font-size="${FONT_SIZE}" direction="ltr" xml:space="preserve">` +
    `<defs>${arrows.join("")}</defs>` +
    `${edges.join("")}${nodes.join("")}</svg>`
  );
}

const svgs = new WeakMap<object, Promise<string | undefined>>();

/** A graph item's data as a standalone SVG, laid out once per data object; undefined for one over `MAX_GRAPH_SIZE`. */
export function graphDataSvg(data: GraphData): Promise<string | undefined> {
  let svg = svgs.get(data);
  if (!svg) {
    svg = layoutGraph(data).then((laid) => laid && graphSvg(laid));
    svgs.set(data, svg);
  }
  return svg;
}
