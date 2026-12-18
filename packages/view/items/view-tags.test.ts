// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Wrapping an item's tags (docs/plan.md D95): the innermost tag of each piece, as a button, and one
 * pass over the most a worker may send. Over a stand-in of the DOM: text nodes that split and
 * elements that keep their children; the browser spec (`tests/steps.spec.ts`) draws them.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MAX_TAGS, type Tag } from "../../protocol/index.ts";
import { wrapTags } from "./view-tags.ts";

type FakeNode = FakeText | FakeElement;

class FakeElement {
  readonly attributes = new Map<string, string>();
  children: FakeNode[] = [];
  parent: FakeElement | undefined;
  hasAttribute = (name: string) => this.attributes.has(name);
  getAttribute = (name: string) => this.attributes.get(name) ?? null;
  setAttribute = (name: string, value: string) => void this.attributes.set(name, value);
  removeAttribute = (name: string) => void this.attributes.delete(name);
  addEventListener() {}
  appendChild(child: FakeNode) {
    child.parent = this;
    this.children.push(child);
    return child;
  }
  append(...nodes: FakeNode[]) {
    for (const n of nodes) this.appendChild(n);
  }
  get text(): string {
    return this.children.map((c) => (c instanceof FakeText ? c.data : c.text)).join("");
  }
}

class FakeText {
  parent: FakeElement | undefined;
  data: string;
  constructor(data: string) {
    this.data = data;
  }
  splitText(at: number): FakeText {
    const tail = new FakeText(this.data.slice(at));
    this.data = this.data.slice(0, at);
    const siblings = this.parent?.children ?? [];
    siblings.splice(siblings.indexOf(this) + 1, 0, tail);
    tail.parent = this.parent;
    return tail;
  }
  replaceWith(node: FakeElement) {
    const siblings = this.parent?.children ?? [];
    siblings[siblings.indexOf(this)] = node;
    node.parent = this.parent;
  }
}

/** The text nodes under `root`, in order, as a tree walker gives them. */
function textsUnder(root: FakeElement): FakeText[] {
  const out: FakeText[] = [];
  const walk = (e: FakeElement) => {
    for (const c of e.children) c instanceof FakeText ? out.push(c) : walk(c);
  };
  walk(root);
  return out;
}

beforeEach(() => {
  vi.stubGlobal("NodeFilter", { SHOW_TEXT: 4 });
  vi.stubGlobal("document", {
    createElement: () => new FakeElement(),
    createTextNode: (data: string) => new FakeText(data),
    createTreeWalker: (root: FakeElement) => {
      const texts = textsUnder(root);
      let i = 0;
      return { nextNode: () => texts[i++] ?? null };
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

/** Each piece of `root`'s text, with the tag it is wrapped in. */
const pieces = (root: FakeElement): string[] =>
  root.children.flatMap((c) =>
    c instanceof FakeText
      ? [c.data]
      : c.attributes.has("data-tag")
        ? [`${c.text}=${c.attributes.get("data-tag")}`]
        : pieces(c),
  );

test("wraps each piece in its innermost tag, a button, across the text's nodes", () => {
  const root = new FakeElement();
  root.append(new FakeText("abc"), new FakeText("def"));
  const tags: Tag[] = [
    { id: "o", from: 1, to: 5 },
    { id: "i", from: 2, to: 4 },
    { id: "z", from: 5, to: 6 },
  ];
  wrapTags(root as unknown as Element, tags);
  expect(pieces(root)).toEqual(["a", "b=o", "c=i", "d=i", "e=o", "f=z"]);
  const button = root.children[1] as FakeElement;
  expect(Object.fromEntries(button.attributes)).toMatchObject({
    role: "button",
    "aria-expanded": "false",
    tabindex: "-1",
  });
});

/** `count` text nodes of four characters, each in a span, and a tag pair every 80 characters. */
function input(count: number): { root: FakeElement; tags: Tag[] } {
  const root = new FakeElement();
  for (let i = 0; i < count; i++) {
    const span = new FakeElement();
    span.append(new FakeText("abcd"));
    root.append(span);
  }
  const tags: Tag[] = [];
  for (let i = 0; i < count / 20; i++) {
    tags.push({ id: `o${i}`, from: i * 80, to: i * 80 + 40 });
    tags.push({ id: `i${i}`, from: i * 80 + 10, to: i * 80 + 30 });
  }
  return { root, tags };
}

/** The CPU time of this thread for a wrap of a fresh `input(count)`, in µs: no other process counts. */
function timed(count: number): number {
  const { root, tags } = input(count);
  const start = process.threadCpuUsage();
  wrapTags(root as unknown as Element, tags);
  const { user, system } = process.threadCpuUsage(start);
  return user + system;
}

test(`wraps ${MAX_TAGS} tags over 50 000 text nodes, in time that grows with the input`, () => {
  // The most a worker sends: 200 000 characters in nodes of four, a tag every 40.
  const { root, tags } = input(50_000);
  expect(tags).toHaveLength(MAX_TAGS);
  wrapTags(root as unknown as Element, tags);
  const wrapped = pieces(root).filter((p) => p.includes("="));
  expect(wrapped.filter((p) => p.endsWith("=i0")).join("").length).toBeGreaterThan(0);
  expect(new Set(wrapped.map((p) => p.split("=")[1])).size).toBe(MAX_TAGS);
  // Eight times the input takes about eight times the work; a pass over the tags or the cuts for
  // each piece would take sixty-four. Measured as this thread's CPU time, fastest of five, the
  // sizes taking turns: no wall clock, so the load of other processes does not count.
  let small = Number.POSITIVE_INFINITY;
  let large = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 5; i++) {
    small = Math.min(small, timed(12_500));
    large = Math.min(large, timed(100_000));
  }
  expect(large / Math.max(small, 500)).toBeLessThan(32);
});
