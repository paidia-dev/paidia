import { describe, expect, it } from "vitest";
import { edgeLines, graphDataSvg, graphSvg, layoutGraph, nodeLines } from "./graph.ts";

describe("graph layout", () => {
  it("places every node, routes every edge, and layers by direction", async () => {
    const layout = await layoutGraph({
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

  it("keeps a rank-skipping edge and a self-loop inside the box, the loop out of its node", async () => {
    const label = "0.5";
    const layout = await layoutGraph({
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
    const svg = graphSvg(await layoutGraph(data));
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
    // One layout per data object.
    expect(graphDataSvg(data)).toBe(graphDataSvg(data));
    expect(await graphDataSvg(data)).toBe(svg);
  });

  it("gives a label of several lines a line each, inside its node, one below another (D188)", async () => {
    const layout = await layoutGraph({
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
    const seven = await layoutGraph({ nodes: [{ id: "a", label: "  x = 1" }], edges: [] });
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
    const long = await layoutGraph({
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

  it("lays out node ids that are names on Object.prototype, and drops characters XML forbids", async () => {
    const ids = ["__proto__", "constructor", "toString", "hasOwnProperty"];
    const layout = await layoutGraph({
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
});
