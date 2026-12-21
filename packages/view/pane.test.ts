// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What a pane lends its items' views (docs/plan.md D126, D168), over a stand-in of the DOM: a tree
 * of nodes with attributes. The browser specs draw whole panes.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Playground } from "../core/facade.ts";
import type { Item } from "../protocol/index.ts";
import type { ItemEnv } from "./item.ts";
import { createPane } from "./pane.ts";

/** Each item's entry, as `createItemEntry` was asked for it. */
const entries: { env: ItemEnv; node: FakeNode; item: Item }[] = [];
vi.mock("./item.ts", () => ({
  createItemEntry: (env: ItemEnv, item: Item) => {
    const entry = { env, node: new FakeNode(), item };
    entries.push(entry);
    return {
      node: entry.node,
      update: (next: Item) => {
        entry.item = next;
      },
    };
  },
}));

class FakeNode {
  parentNode: FakeNode | null = null;
  readonly childNodes: FakeNode[] = [];
  readonly #attributes = new Map<string, string>();
  readonly #listeners = new Map<string, () => void>();
  textContent = "";
  hidden = false;
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get nextSibling(): FakeNode | null {
    const all = this.parentNode?.childNodes ?? [];
    return all[all.indexOf(this) + 1] ?? null;
  }
  hasAttribute = (name: string) => this.#attributes.has(name);
  getAttribute = (name: string) => this.#attributes.get(name) ?? null;
  setAttribute = (name: string, value: string) => void this.#attributes.set(name, value);
  removeAttribute = (name: string) => void this.#attributes.delete(name);
  querySelector = () => null;
  addEventListener = (name: string, f: () => void) => void this.#listeners.set(name, f);
  dispatch = (name: string) => this.#listeners.get(name)?.();
  insertBefore(node: FakeNode, before: FakeNode | null) {
    node.remove();
    const at = before ? this.childNodes.indexOf(before) : this.childNodes.length;
    this.childNodes.splice(at, 0, node);
    node.parentNode = this;
    return node;
  }
  appendChild = (node: FakeNode) => this.insertBefore(node, null);
  append = (...nodes: FakeNode[]) => nodes.forEach((n) => void this.appendChild(n));
  removeChild(node: FakeNode) {
    this.childNodes.splice(this.childNodes.indexOf(node), 1);
    node.parentNode = null;
  }
  remove = () => this.parentNode?.removeChild(this);
}

beforeEach(() => {
  entries.length = 0;
  const make = () => new FakeNode();
  vi.stubGlobal("document", { createElement: make, createComment: make, createTextNode: make });
});
afterEach(() => vi.unstubAllGlobals());

/** A pane of the output `run`, whose items are `items`: a new array at each question, as the model's. */
function rig() {
  let items: Item[] = [];
  let status = "idle";
  const pg = {
    shown: () => () => {},
    output: () => ({ items: [...items], status }),
    outputs: [{ id: "run", title: "Output", triggers: ["run"] }],
    state: { stale: [] },
    snapshot: { degraded: [], variant: undefined },
  } as unknown as Playground;
  const pane = createPane({ pg, output: "run", translator: () => ((key: string) => key) as never });
  return {
    pane,
    show(next: Item[], as = "ok") {
      items = next;
      status = as;
      pane.update();
    },
  };
}

const image = (alt: string): Item => ({ kind: "image/png", data: { base64: "", alt } });

test("the views of a pane count over one array of its items, a new one at the next update", () => {
  const { show } = rig();
  const items = [image("a"), image("b")];
  show(items);
  const [a, b] = entries;
  const drawn = a?.env.items();
  expect(drawn).toEqual(items);
  expect(drawn?.[1]).toBe(b?.item);
  expect(b?.env.items()).toBe(drawn);
  show([...items, image("c")]);
  expect(a?.env.items()).toHaveLength(3);
});
