// SPDX-License-Identifier: MIT OR Apache-2.0
import { afterEach, expect, test, vi } from "vitest";
import { graphList, graphNode } from "./view-graph.ts";

/** Just enough of a document for `s()`: elements that keep their attributes. */
function fakeDocument() {
  const element = () => {
    const attributes = new Map<string, string>();
    return {
      hasAttribute: (name: string) => attributes.has(name),
      getAttribute: (name: string) => attributes.get(name) ?? null,
      setAttribute: (name: string, value: string) => void attributes.set(name, value),
      removeAttribute: (name: string) => void attributes.delete(name),
      addEventListener: () => {},
      appendChild: (child: unknown) => child,
      textContent: "",
    };
  };
  return { createElement: element, createElementNS: element, createTextNode: element };
}

afterEach(() => vi.unstubAllGlobals());

// A worker's `kind` is item data: it makes at most one class token (D105), so it cannot add a
// class the page's sheet styles.
test("a graph node's kind is one class token", () => {
  vi.stubGlobal("document", fakeDocument());
  const classOf = (kind: string | undefined) =>
    (
      graphNode({ x: 0, y: 0, width: 1, height: 1, label: "x", kind } as never) as unknown as {
        getAttribute(n: string): string | null;
      }
    ).getAttribute("class");
  expect(classOf("a b")).toBe("pg-graph-node pg-kind-ab");
  expect(classOf(undefined)).toBe("pg-graph-node");
});

// A picture's words for who does not see it (WCAG 1.1.1): every node, and where its edges go.
test("a graph's list says each node and what its edges go to, each word of the package isolated", () => {
  type Said = { name: string; text: string; children: Said[] };
  const node = (name: string, text = ""): Said & Record<string, unknown> => {
    const children: Said[] = [];
    return {
      name,
      text,
      children,
      hasAttribute: () => false,
      getAttribute: () => null,
      setAttribute: () => {},
      appendChild: (child: Said) => children.push(child),
    };
  };
  vi.stubGlobal("document", {
    createElement: (name: string) => node(name),
    createTextNode: (text: string) => node("", text),
  });
  const read = ({ name, text, children }: Said): string =>
    name ? `<${name}>${children.map(read).join("")}</${name}>` : text;
  // By the first line of its label where an edge goes to it (D188).
  const nodes = ["a", "b"].map((id) => ({ id, label: `n${id}` }));
  const several = nodes.map((n) => ({ ...n, label: `${n.label}\nmore` }));
  const edges = [
    { from: "a", to: "b", label: "goes" },
    { from: "a", to: "a" },
  ];
  expect(read(graphList({ nodes, edges } as never) as unknown as Said)).toBe(
    "<ul><li><bdi>na</bdi><ul><li>→ <bdi>nb</bdi> <bdi>goes</bdi></li><li>→ <bdi>na</bdi></li></ul></li><li><bdi>nb</bdi></li></ul>",
  );
  // Without a direction an edge is told at both of its ends, and what stands out is said to.
  const strong = [{ ...nodes[0], strong: true }, nodes[1]];
  const chosen = [{ ...edges[0], strong: true }, edges[1]];
  expect(read(graphList({ nodes: strong, edges: chosen } as never, true) as unknown as Said)).toBe(
    "<ul><li><bdi><strong>na</strong></bdi><ul><li>— <bdi><strong>nb</strong></bdi> <bdi><strong>goes</strong></bdi></li><li>— <bdi>na</bdi></li></ul></li><li><bdi>nb</bdi><ul><li>— <bdi><strong>na</strong></bdi> <bdi><strong>goes</strong></bdi></li></ul></li></ul>",
  );
  expect(read(graphList({ nodes: several, edges: [edges[0]] } as never) as unknown as Said)).toBe(
    "<ul><li><bdi>na\nmore</bdi><ul><li>→ <bdi>nb</bdi> <bdi>goes</bdi></li></ul></li><li><bdi>nb\nmore</bdi></li></ul>",
  );
});
