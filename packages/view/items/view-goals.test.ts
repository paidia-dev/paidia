// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * One goal drawn (docs/plan.md D95, D163), over a stand-in of the DOM: elements that keep their
 * attributes and children, text nodes that keep their data. The browser spec
 * (`tests/steps.spec.ts`) draws whole goals items.
 */
import { afterEach, expect, test, vi } from "vitest";
import { goalSection } from "./view-goals.ts";

interface FakeElement {
  readonly tag: string;
  readonly attributes: Map<string, string>;
  readonly children: (FakeElement | { readonly data: string })[];
}

function fakeDocument() {
  const createElement = (tag: string) => {
    const attributes = new Map<string, string>();
    const children: FakeElement["children"] = [];
    return {
      tag,
      attributes,
      children,
      hasAttribute: (name: string) => attributes.has(name),
      getAttribute: (name: string) => attributes.get(name) ?? null,
      setAttribute: (name: string, value: string) => void attributes.set(name, value),
      removeAttribute: (name: string) => void attributes.delete(name),
      addEventListener: () => {},
      appendChild(child: FakeElement) {
        children.push(child);
        return child;
      },
    };
  };
  return { createElement, createTextNode: (data: string) => ({ data }) };
}

afterEach(() => vi.unstubAllGlobals());

test("a goal's name is drawn as text, above its hypotheses; a goal without one has none", () => {
  vi.stubGlobal("document", fakeDocument());
  const line = () => document.createElement("span");
  const conclusion = { text: "P n" };
  const named = goalSection(
    { name: "<b>succ</b>", hypotheses: [{ names: ["n"], type: { text: "nat" } }], conclusion },
    null,
    line,
  ) as unknown as FakeElement;
  const [name, hypotheses] = named.children as FakeElement[];
  expect(name?.attributes.get("class")).toBe("pg-goal-name");
  expect(name?.children).toMatchObject([{ tag: "bdi", children: [{ data: "<b>succ</b>" }] }]);
  expect(hypotheses?.attributes.get("class")).toBe("pg-goal-hypotheses");
  const anonymous = goalSection(
    { hypotheses: [], conclusion },
    null,
    line,
  ) as unknown as FakeElement;
  expect(anonymous.children.map((c) => (c as FakeElement).attributes.get("class"))).toEqual([
    "pg-goal-rule",
    "pg-goal-conclusion",
  ]);
});
