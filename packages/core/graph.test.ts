import { describe, expect, it } from "vitest";
import { edgeLines, edgePath, graphDataSvg, graphSvg, layoutGraph, nodeLines } from "./graph.ts";

type Data = Parameters<typeof layoutGraph>[0];

/** The layout of a graph that is not too large. */
async function laidOut(data: Data) {
  const layout = await layoutGraph(data);
  if (!layout) throw new Error("not laid out");
  return layout;
}

/** `count` nodes, and an edge for each pair of their indexes. */
const graph = (count: number, pairs: [number, number][]): Data => ({
  nodes: Array.from({ length: count }, (_, i) => ({ id: `${i}`, label: `node ${i}` })),
  edges: pairs.map(([from, to]) => ({ from: `${from}`, to: `${to}` })),
});
const chain = (count: number) =>
  Array.from({ length: count - 1 }, (_, i): [number, number] => [i, i + 1]);

describe("graph layout", () => {
  it("places every node, routes every edge, and layers by direction", async () => {
    const layout = await laidOut({
      nodes: [
        { id: "a", label: "λx. x x" },
        { id: "b", label: "x", kind: "var" },
        { id: "c", label: "x" },
      ],
      edges: [
        { from: "a", to: "b", label: "fun" },
        { from: "a", to: "c" },
        { from: "a", to: "missing" },
      ],
      layout: "tree",
    });
    expect(layout.nodes.map((n) => n.id)).toEqual(["a", "b", "c"]);
    expect(layout.edges).toHaveLength(2);
    const at = (id: string) => layout.nodes.find((n) => n.id === id);
    expect(at("b")?.y).toBeGreaterThan(at("a")?.y ?? Infinity);
    expect(at("b")?.kind).toBe("var");
    for (const e of layout.edges) expect(e.points.length).toBeGreaterThanOrEqual(2);
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.height).toBeGreaterThan(0);
  });

  it("keeps the order of the edges in a tree, and crosses no lines in another graph", async () => {
    const across = async (data: Data) =>
      (await laidOut(data)).nodes.toSorted((a, b) => a.x - b.x).map(({ id }) => id);
    // (f (g y)) x: the longer branch does not come last.
    const leaves = (ids: string[]) => ids.filter((id) => ["1", "4", "2"].includes(id));
    const tree = graph(5, [
      [0, 1],
      [0, 3],
      [3, 4],
      [0, 2],
    ]);
    expect(leaves(await across(tree))).toEqual(["1", "4", "2"]);
    const crossed = graph(4, [
      [0, 3],
      [1, 2],
      [1, 3],
    ]);
    const x = new Map((await laidOut(crossed)).nodes.map(({ id, x }) => [id, x] as const));
    const sign = (a: string, b: string) => Math.sign((x.get(a) ?? 0) - (x.get(b) ?? 0));
    expect(sign("0", "1")).toBe(sign("3", "2"));
  });

  it("keeps a rank-skipping edge and a self-loop inside the box, the loop out of its node", async () => {
    const label = "0.5";
    const layout = await laidOut({
      nodes: [
        { id: "n0", label: "zero" },
        { id: "n1", label: "one" },
        { id: "n2", label: "two" },
      ],
      edges: [
        { from: "n0", to: "n1", label },
        { from: "n1", to: "n2", label },
        { from: "n0", to: "n2", label },
        { from: "n1", to: "n1", label },
      ],
    });
    for (const e of layout.edges)
      for (const p of e.points) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(layout.width);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(layout.height);
      }
    for (const n of layout.nodes) expect(n.x - n.width / 2).toBeGreaterThanOrEqual(0);
    const one = layout.nodes.find((n) => n.id === "n1");
    const loop = layout.edges.find((e) => e.from === "n1" && e.to === "n1");
    const right = (one?.x ?? 0) + (one?.width ?? 0) / 2;
    // It leaves the node's right side, bulges out, and comes back below where it left.
    expect(loop?.points[0]?.x).toBeCloseTo(right);
    expect(loop?.points.at(-1)?.x).toBeCloseTo(right);
    expect(loop?.points.at(-1)?.y).toBeGreaterThan(loop?.points[0]?.y ?? Infinity);
    expect(Math.max(...(loop?.points ?? []).map((p) => p.x))).toBeGreaterThan(right + 10);
  });

  it("draws a standalone SVG in currentColor, with every label escaped", async () => {
    const data = {
      nodes: [
        { id: "a", label: "<script>&" },
        { id: "b", label: 'say "hi"' },
      ],
      edges: [{ from: "a", to: "b", label: "a<b" }],
    };
    const svg = graphSvg(await laidOut(data));
    expect(svg).toMatch(
      /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 [\d.]+ [\d.]+"/,
    );
    expect(svg).toContain("&lt;script&gt;&amp;");
    expect(svg).toContain("say &quot;hi&quot;");
    expect(svg).toContain(">a&lt;b</text>");
    expect(svg).not.toMatch(/<script|class=|style=|var\(/);
    expect(svg.match(/<rect /g)).toHaveLength(2);
    expect(svg.match(/marker-end="url\(#a\)"/g)).toHaveLength(1);
    expect(svg).toContain('fill="currentColor"');
    expect(svg).not.toContain('font-weight="700"');
    // What stands out has a wider line and bold words, and an edge without a direction no arrow.
    const [a, b] = data.nodes as [Data["nodes"][number], Data["nodes"][number]];
    const strong = {
      nodes: [{ ...a, strong: true }, b],
      edges: [{ from: "a", to: "b", strong: true }],
    };
    const marked = graphSvg(await laidOut(strong));
    expect(marked.match(/<g font-weight="700"><(?:rect|path)[^>]*stroke-width="2"/g)).toHaveLength(
      2,
    );
    expect(marked).toContain('marker-end="url(#b)"');
    expect(graphSvg(await laidOut({ ...strong, directed: false }))).not.toContain("marker-end");
    // One layout per data object.
    expect(graphDataSvg(data)).toBe(graphDataSvg(data));
    expect(await graphDataSvg(data)).toBe(svg);
  });

  it("gives a label of several lines a line each, inside its node, one below another (D188)", async () => {
    const layout = await laidOut({
      nodes: [
        { id: "a", label: "entry:\n  x = 1\r\n  jump" },
        { id: "b", label: "exit" },
      ],
      edges: [
        { from: "a", to: "b", label: "if x\nis 1" },
        { from: "a", to: "a", label: "loop\nagain" },
      ],
    });
    const [a, b] = layout.nodes.map((n) => ({ ...n, ...nodeLines(n) }));
    expect(a?.lines.map((l) => l.text)).toEqual(["entry:", "  x = 1", "  jump"]);
    expect([a?.anchor, b?.anchor]).toEqual(["start", "middle"]);
    expect(a?.height).toBeGreaterThan(2 * (b?.height ?? Infinity));
    // As wide as its longest line.
    const seven = await laidOut({ nodes: [{ id: "a", label: "  x = 1" }], edges: [] });
    expect(a?.width).toBe(seven.nodes[0]?.width);
    const inside = (y: number, top: number, bottom: number) => y - 7 >= top && y + 7 <= bottom;
    for (const [i, { y }] of (a?.lines ?? []).entries()) {
      expect(
        inside(y, (a?.y ?? 0) - (a?.height ?? 0) / 2, (a?.y ?? 0) + (a?.height ?? 0) / 2),
      ).toBe(true);
      if (i > 0) expect(y - (a?.lines[i - 1]?.y ?? 0)).toBeGreaterThan(14);
    }
    for (const e of layout.edges) {
      const lines = edgeLines(e);
      expect(lines).toHaveLength(2);
      for (const { y } of lines) expect(inside(y, 0, layout.height)).toBe(true);
    }
    const svg = graphSvg(layout);
    expect(svg).toContain(">  x = 1</text>");
    expect(svg).toContain('xml:space="preserve"');
    // However many lines a server sends, 50 are drawn, the last a sign that there are more (D194).
    const label = (lines: number) => Array.from({ length: lines }, (_, i) => `l${i}`).join("\n");
    const long = await laidOut({
      nodes: [
        { id: "a", label: label(50) },
        { id: "b", label: label(1e6) },
      ],
      edges: [{ from: "a", to: "b", label: label(51) }],
    });
    const drawn = [
      ...long.nodes.map((n) => nodeLines(n).lines),
      ...long.edges.map((e) => edgeLines(e)),
    ].map((lines) => [lines.length, lines.at(-1)?.text]);
    expect(drawn).toEqual([
      [50, "l49"],
      [50, "…"],
      [50, "…"],
    ]);
  });

  it("rounds the corners of an edge, and sets its label beside the line, never on it", async () => {
    const pairs = "ab ac ad ae bc:c ec:d\\nor e da:back cc:loop ac:a longer one".split(
      / (?=\w\w(?::| |$))/,
    );
    const layout = await laidOut({
      nodes: [..."abcde"].map((id) => ({ id, label: id })),
      edges: pairs.map((pair) => {
        const [ends = "", label = "x"] = pair.split(":");
        return { from: ends.charAt(0), to: ends.charAt(1), label: label.replace("\\n", "\n") };
      }),
    });
    expect(layout.edges).toHaveLength(9);
    for (const e of layout.edges) {
      const [start = "", ...curves] = edgePath(e.points).split(/ ?[LQ]| /);
      const [first, ...rest] = [start.slice(1), ...curves].map((at) => at.split(",").map(Number));
      expect(first).toHaveLength(2);
      // The line in small steps: straight to a corner, then the curve around it.
      const drawn: number[][] = [];
      let at = first as number[];
      const steps = Array.from({ length: 21 }, (_, i) => i / 20);
      const mix = (p: number[], q: number[], t: number) =>
        p.map((v, i) => v + ((q[i] ?? 0) - v) * t);
      while (rest.length > 1) {
        const [from, corner, to] = rest.splice(0, 3) as [number[], number[], number[]];
        for (const t of steps) drawn.push(mix(at, from, t));
        for (const t of steps) drawn.push(mix(mix(from, corner, t), mix(corner, to, t), t));
        at = to;
      }
      for (const t of steps) drawn.push(mix(at, rest[0] as number[], t));
      for (const { text, x, y } of edgeLines(e))
        for (const [px = 0, py = 0] of drawn)
          expect(px > x - 1 && px < x + 7.8 * text.length && Math.abs(py - y) < 5).toBe(false);
    }
  });

  it("lays out node ids that are names on Object.prototype, and drops characters XML forbids", async () => {
    const ids = ["__proto__", "constructor", "toString", "hasOwnProperty"];
    const layout = await laidOut({
      nodes: ids.map((id) => ({ id, label: `n\u0000${id}\u000b` })),
      edges: ids.slice(1).map((to) => ({ from: "__proto__", to })),
    });
    expect(layout.nodes.map((n) => n.id)).toEqual(ids);
    expect(layout.edges).toHaveLength(3);
    for (const n of layout.nodes) expect(Number.isFinite(n.x + n.y)).toBe(true);
    const svg = graphSvg(layout);
    // biome-ignore lint/suspicious/noControlCharactersInRegex: the point of the check
    expect(svg).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
    expect(svg).toContain(">nconstructor</text>");
  });

  it("draws a graph of 1000 nodes, and none that would hold the page (D241)", async () => {
    // A tree of 1000 nodes, a fifth of them with a second edge into it.
    const tree = Array.from({ length: 999 }, (_, i): [number, number] => [i >> 1, i + 1]);
    const second = Array.from({ length: 200 }, (_, i): [number, number] => [i, 2 * i + 40]);
    const layout = await laidOut(graph(1000, [...tree, ...second]));
    expect(layout.nodes).toHaveLength(1000);
    // One node below another, more of them than a function can call itself for.
    expect((await laidOut(graph(1600, chain(1600)))).edges).toHaveLength(1599);

    // Trees of 1000 nodes, however deep: each edge crosses one level.
    const half = Array.from({ length: 500 }, (_, i) => i);
    const list = half.flatMap((i): [number, number][] => [
      [2 * i, 2 * i + 1],
      ...(i ? [[2 * i - 2, 2 * i] satisfies [number, number]] : []),
    ]);
    // The same list with every other pair of nodes turned round, so that it has many tops.
    const turned = list.map(([a, b], i): [number, number] => (i % 4 < 2 ? [a, b] : [b, a]));
    for (const tree of [list, turned]) {
      const { nodes, edges } = await laidOut(graph(1000, tree));
      const y = new Map(nodes.map((n) => [n.id, n.y]));
      for (const e of edges) expect((y.get(e.to) ?? 0) - (y.get(e.from) ?? 0)).toBeCloseTo(28 + 40);
    }
    // Under the size where dagre chooses the levels, a list of 100 cells.
    expect((await laidOut(graph(200, list.slice(0, 199)))).edges).toHaveLength(199);

    // Few nodes and edges, but each edge crosses a hundred levels or more: forwards, then back.
    const from = (start: number) =>
      Array.from({ length: 60 }, (_, i): [number, number] => [start, start ? i : 199 - i]);
    for (const long of [from(0), from(199)])
      expect(await layoutGraph(graph(200, [...chain(200), ...long]))).toBeUndefined();
    // Random edges, two for each node; the numbers are the same each time.
    let seed = 1;
    const random = () => {
      seed = (seed * 48271) % 2147483647;
      return seed % 500;
    };
    const tangle = Array.from({ length: 1000 }, (): [number, number] => [random(), random()]);
    expect(await layoutGraph(graph(500, tangle))).toBeUndefined();
    const many = graph(3000, tree.concat(tree, tree));
    expect(await layoutGraph(many)).toBeUndefined();
    expect(await graphDataSvg(many)).toBeUndefined();
  });
});
