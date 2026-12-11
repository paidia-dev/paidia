import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AutorunEntry, AutorunFacts, PageHost } from "../switch.ts";
import { page } from "./page.ts";

/** A fake of the browser's observer: `near(element)` is the element coming near the viewport. */
class Observer {
  static all: Observer[] = [];
  readonly watching = new Set<Element>();
  readonly callback: (changes: unknown[]) => void;
  constructor(callback: (changes: unknown[]) => void) {
    this.callback = callback;
    Observer.all.push(this);
  }
  observe(element: Element) {
    this.watching.add(element);
  }
  unobserve(element: Element) {
    this.watching.delete(element);
  }
}
const near = (...elements: Element[]) => {
  const observer = Observer.all[0] as Observer;
  observer.callback(elements.map((target) => ({ target, isIntersecting: true })));
};

const good: AutorunFacts = { hash: "h", originalHash: "h", provenances: ["page"], remote: false };
const host = { autorunBy: () => ({ autorun: true }) } as unknown as PageHost;

/** Elements in document order: `compareDocumentPosition` says which follows. */
const elements = (n: number): Element[] => {
  const list: Element[] = [];
  for (let i = 0; i < n; i++)
    list.push({
      compareDocumentPosition: (other: Element) =>
        list.indexOf(other) > i ? 4 /* FOLLOWING */ : 2 /* PRECEDING */,
    } as unknown as Element);
  return list;
};

beforeEach(() => {
  Observer.all = [];
  vi.stubGlobal("IntersectionObserver", Observer);
  vi.stubGlobal("Node", { DOCUMENT_POSITION_FOLLOWING: 4 });
  vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => {} });
  vi.stubGlobal("navigator", {});
});
afterEach(() => vi.unstubAllGlobals());

describe("the autorun switch's rules (D123)", () => {
  it("allows only the page's original text, wholly the page's, in the browser, without Save-Data", async () => {
    const { autorun } = page("marked", host);
    expect(autorun.permits(good)).toBe(true);
    for (const refused of [
      { hash: "other" },
      { provenances: ["page", "reader"] },
      { provenances: ["foreign", "page"] },
      { remote: true },
    ])
      expect(autorun.permits({ ...good, ...refused }), JSON.stringify(refused)).toBe(false);
    vi.stubGlobal("navigator", { connection: { saveData: true } });
    expect(autorun.permits(good)).toBe(false);
  });

  it("starts the marked playgrounds one after the other, in document order, once each, when near", async () => {
    const { autorun } = page("marked", host);
    const [a, b, c] = elements(3) as [Element, Element, Element];
    const log: string[] = [];
    const finish: (() => void)[] = [];
    const entry = (near: Element, name: string, facts = good): AutorunEntry => ({
      near,
      facts: () => facts,
      start: () => {
        log.push(name);
        return new Promise<void>((resolve) => finish.push(resolve));
      },
    });
    autorun.enlist(entry(a, "a"));
    autorun.enlist(entry(b, "b"));
    autorun.enlist(entry(c, "c", { ...good, hash: "edited" }));
    // Not near: nothing starts. Near in the wrong order: still document order.
    expect(log).toEqual([]);
    near(c, b);
    expect(log).toEqual(["b"]);
    near(a);
    // One at a time: `a` waits for `b`; `c` was refused for its text and never starts.
    expect(log).toEqual(["b"]);
    finish.shift()?.();
    await vi.waitFor(() => expect(log).toEqual(["b", "a"]));
    finish.shift()?.();
    await Promise.resolve();
    expect(log).toEqual(["b", "a"]);
  });

  it("waits while the document is hidden, and withdraws an entry that was removed", async () => {
    const [a, b] = elements(2) as [Element, Element];
    const started: string[] = [];
    const listeners: (() => void)[] = [];
    const doc = {
      visibilityState: "hidden",
      addEventListener: (_: string, f: () => void) => listeners.push(f),
    };
    vi.stubGlobal("document", doc);
    const { autorun: again } = page("marked", host);
    const make = (near: Element, name: string): AutorunEntry => ({
      near,
      facts: () => good,
      start: async () => void started.push(name),
    });
    again.enlist(make(a, "a"));
    const withdraw = again.enlist(make(b, "b"));
    withdraw();
    Observer.all[0]?.callback([{ target: a, isIntersecting: true }]);
    expect(started).toEqual([]);
    doc.visibilityState = "visible";
    for (const f of listeners) f();
    await vi.waitFor(() => expect(started).toEqual(["a"]));
  });
});
