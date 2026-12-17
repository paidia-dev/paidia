// SPDX-License-Identifier: MIT OR Apache-2.0
import { afterEach, expect, test, vi } from "vitest";
import { graphNode } from "./view-graph.ts";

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
