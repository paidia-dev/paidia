// SPDX-License-Identifier: MIT OR Apache-2.0
import { afterEach, expect, test, vi } from "vitest";
import { node } from "./view-tree.ts";

/** Just enough of a document for `h()`: elements that keep their attributes. */
function fakeDocument() {
  const element = () => {
    const attributes = new Map<string, string>();
    const self = {
      attributes,
      hasAttribute: (name: string) => attributes.has(name),
      getAttribute: (name: string) => attributes.get(name) ?? null,
      setAttribute: (name: string, value: string) => void attributes.set(name, value),
      removeAttribute: (name: string) => void attributes.delete(name),
      addEventListener: () => {},
      appendChild: (child: unknown) => child,
      append: () => {},
      textContent: "",
    };
    return self;
  };
  return { createElement: element, createElementNS: element, createTextNode: element };
}

afterEach(() => vi.unstubAllGlobals());

// A worker's `kind` is item data: it makes at most one class token (D105), so it cannot add a
// class the page's sheet styles.
test("a tree node's kind is one class token", () => {
  vi.stubGlobal("document", fakeDocument());
  const links = { add: () => {} } as never;
  const classOf = (kind: string | undefined) =>
    (
      node({ label: "x", kind } as never, links, () => {}) as unknown as {
        getAttribute(n: string): string | null;
      }
    ).getAttribute("class");
  expect(classOf("a b")).toBe("pg-kind-ab");
  expect(classOf('x" onclick="y')).toBe("pg-kind-xonclicky");
  expect(classOf(undefined)).toBeNull();
});
