// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What a pane lends its items' views (docs/plan.md D126, D168), and when it shows the page's copy,
 * over a stand-in of the DOM: a tree of nodes with attributes. The browser specs draw whole panes.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PlaygroundModel } from "../core/facade.ts";
import { createTranslator } from "../core/i18n.ts";
import { configure } from "../kernel/index.ts";
import type { Item } from "../protocol/index.ts";
import type { ItemEnv } from "./item.ts";
import { createPane, type Pane, type PaneOptions } from "./pane.ts";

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
  readonly children: FakeNode[] = [];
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
  assignedElements = () => [this];
  matches = () => false;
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
  vi.stubGlobal("document", {
    createElement: make,
    createComment: make,
    createTextNode: make,
    addEventListener: () => {},
  });
  vi.stubGlobal("Document", class {});
  vi.stubGlobal("addEventListener", () => {});
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** A playground with the output `run`, whose items are a new array at each question, as the model's. */
function rig() {
  let items: Item[] = [];
  let status = "idle";
  let since = 0;
  let ms: number | undefined;
  let pane: Pane;
  const pg = {
    showing: () => () => {},
    output: () => ({ items: [...items], status, ms }),
    isCurrent: () => false,
    installed: () => undefined,
    outputs: [{ id: "run", title: "Output", triggers: ["run"] }],
    state: { stale: [], engine: "ready" },
    progressOf: () => ({ since: status === "running" ? since : undefined }),
    snapshot: { degraded: [], variant: undefined },
  } as unknown as PlaygroundModel;
  return {
    /** A new pane, as when its tab is selected, with the page's copy: whether that shows, and the pane's words. */
    open(only: Partial<Pick<PaneOptions, "chrome" | "items" | "timed" | "translator">> = {}) {
      const translator = () => ((key: string) => key) as never;
      pane = createPane({ pg, output: "run", translator, ...only });
      const nodes = (pane.root as unknown as FakeNode).childNodes;
      const slot = nodes.find((n) => n.getAttribute("name") === "output-run") as FakeNode;
      slot.dispatch("slotchange");
      return () => ({ copy: !slot.hidden, words: nodes.map((n) => n.textContent).join("") });
    },
    last: () => (pane.root as unknown as FakeNode).childNodes.at(-1),
    show(next: Item[], as = "ok", took?: number) {
      if (as === "running" && status !== "running") since = Date.now();
      items = next;
      status = as;
      ms = took;
      pane.update();
    },
  };
}

const image = (alt: string): Item => ({ kind: "image/png", data: { base64: "", alt } });

test("the views of a pane count over one array of its items, a new one at the next update", () => {
  const { open, show } = rig();
  open();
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

test("the views of a part's pane count over the items it shows, not the output's (D174)", () => {
  const { open, show } = rig();
  open({ items: (all) => all.slice(1) });
  const items = [image("a"), image("b")];
  show(items);
  expect(entries.map((entry) => entry.item)).toEqual([items[1]]);
  expect(entries[0]?.env.items()).toEqual([items[1]]);
});

test("where the site asks, the last line of a pane says how long the run took, and has its place before (D191)", () => {
  configure({ showRunTime: true });
  const translator = () => createTranslator("en");
  const { open, show, last } = rig();
  open({ translator });
  expect(last()?.getAttribute("part")).toBeNull();
  for (const [ms, said] of [
    [38, "38 ms"],
    [1234, "1.2 s"],
    [59_960, "1 min 0 s"],
    [65_000, "1 min 5 s"],
  ] as const) {
    show([image("a")], "running");
    expect([last()?.getAttribute("part"), last()?.textContent]).toEqual(["run-time", ""]);
    show([image("a"), image("b")], "ok", ms);
    expect(last()?.textContent).toBe(`Finished in ${said}`);
  }
  show([], "error", 5);
  expect(last()?.textContent).toBe("");
  configure({ showRunTime: false });
  show([], "ok", 5);
  expect(last()?.getAttribute("part")).toBeNull();
});

test("the page's copy stays, as an earlier run's, until a run gives a result, and is back after a Reset (D168, D229)", () => {
  vi.useFakeTimers();
  const { open, show } = rig();
  const first = open();
  expect(first()).toEqual({ copy: true, words: "" });
  show([], "running");
  expect(first()).toEqual({ copy: true, words: "srRunning" });
  // A run of less than a second ends before any words of this.
  vi.advanceTimersByTime(1000);
  expect(first()).toEqual({ copy: true, words: "earliersrRunning" });
  vi.advanceTimersByTime(2000);
  expect(first()).toEqual({ copy: true, words: "earlier progresssrRunning" });
  show([], "failed");
  expect(first()).toEqual({ copy: true, words: "couldNotRunearlier" });
  show([], "running");
  show([]);
  // It says that nothing came, and still does while the next run goes on.
  expect(first()).toEqual({ copy: false, words: "nothingToShow" });
  show([], "running");
  expect(first().words).toContain("nothingToShow");
  show([image("a")]);
  expect(first().words).toBe("");
  show([]);
  // Another tab, and back.
  const second = open();
  expect(second()).toEqual({ copy: false, words: "nothingToShow" });
  show([], "idle");
  expect(second()).toEqual({ copy: true, words: "" });
});

test("a run that goes on for 3 s says so above its items, in a line that was there (D188)", () => {
  vi.useFakeTimers();
  const { open, show } = rig();
  const seen = open({ chrome: "none" });
  show([image("a")]);
  show([image("a")], "running");
  vi.advanceTimersByTime(2000);
  expect(seen().words).toBe("srRunning");
  vi.advanceTimersByTime(1000);
  expect(seen().words).toBe("progresssrRunning");
  show([image("a")]);
  expect(seen().words).toBe("");
  // No timer is left once the run is over.
  expect(vi.getTimerCount()).toBe(0);
});
