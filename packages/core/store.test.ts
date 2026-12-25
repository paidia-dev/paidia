import { describe, expect, it } from "vitest";
import { createStore, share } from "./store.ts";

interface S {
  version: number;
  a: { n: number }[];
  b: string;
}

const make = () => createStore<S>({ a: [{ n: 1 }, { n: 2 }], b: "x" });
const tick = () => new Promise<void>((r) => queueMicrotask(r));

describe("share", () => {
  it("keeps the identity of what is equal, and of the array when every element is", () => {
    const prev = { list: [{ n: 1 }, { n: 2 }], s: "x" };
    const next = share(prev, { list: [{ n: 1 }, { n: 3 }], s: "x" });
    expect(next).not.toBe(prev);
    expect(next.list[0]).toBe(prev.list[0]);
    expect(next.list[1]).not.toBe(prev.list[1]);
    expect(share(prev, { list: [{ n: 1 }, { n: 2 }], s: "x" })).toBe(prev);
  });

  it("compares class instances by identity", () => {
    const e = new Error("x");
    expect(share({ e }, { e: new Error("x") }).e).not.toBe(e);
    expect(share({ e }, { e }).e).toBe(e);
  });

  it("gives what is nested deeper than the stack as it is", () => {
    const deep = () => {
      let node: object = {};
      for (let i = 0; i < 50_000; i++) node = { node };
      return node;
    };
    const next = deep();
    expect(share(deep(), next)).toBe(next);
  });
});

describe("the store", () => {
  it("returns the same snapshot until a commit differs", () => {
    const store = make();
    const first = store.get();
    expect(store.get()).toBe(first);
    expect(store.commit({ a: [{ n: 1 }, { n: 2 }], b: "x" })).toBe(false);
    expect(store.get()).toBe(first);
    expect(store.commit({ a: [{ n: 1 }, { n: 2 }], b: "y" })).toBe(true);
    const second = store.get();
    expect(second).not.toBe(first);
    expect(second.version).toBe(first.version + 1);
    expect(second.a).toBe(first.a);
  });

  it("notifies once per microtask, with no argument", async () => {
    const store = make();
    const calls: unknown[][] = [];
    store.subscribe((...args: unknown[]) => calls.push(args));
    store.commit({ a: [], b: "1" });
    store.commit({ a: [], b: "2" });
    expect(calls).toEqual([]);
    await tick();
    expect(calls).toEqual([[]]);
    store.commit({ a: [], b: "2" });
    await tick();
    expect(calls).toHaveLength(1);
    store.touch();
    await tick();
    expect(calls).toHaveLength(2);
  });

  it("stops notifying after unsubscribe and after dispose", async () => {
    const store = make();
    let n = 0;
    const off = store.subscribe(() => n++);
    off();
    store.commit({ a: [], b: "1" });
    await tick();
    expect(n).toBe(0);
    store.subscribe(() => n++);
    store.commit({ a: [], b: "2" });
    store.dispose();
    await tick();
    expect(n).toBe(0);
  });

  it("selects a part that stays identical until it changes, and notifies only then", async () => {
    const store = make();
    const part = store.select((s) => s.a);
    const first = part.get();
    let n = 0;
    part.subscribe(() => n++);
    store.commit({ a: [{ n: 1 }, { n: 2 }], b: "other" });
    await tick();
    expect(part.get()).toBe(first);
    expect(n).toBe(0);
    store.commit({ a: [{ n: 1 }, { n: 9 }], b: "other" });
    await tick();
    expect(part.get()).not.toBe(first);
    expect(part.get()[0]).toBe(first[0]);
    expect(n).toBe(1);
  });

  it("picks anew at each read: a `pick` may read more than the snapshot", () => {
    const store = make();
    let shown: "a" | "copy" = "a";
    const part = store.select((s) => (shown === "a" ? s.a : s.a.map((x) => ({ ...x }))));
    expect(part.get()).toBe(store.get().a);
    shown = "copy";
    // Equal to what it gave before, so the same object: a list made anew is no change.
    expect(part.get()).toBe(store.get().a);
    let n = 1;
    const other = store.select((s) => s.a[n]);
    expect(other.get()).toEqual({ n: 2 });
    n = 0;
    expect(other.get()).toEqual({ n: 1 });
  });

  it("tells each listener of a part that is not the one read last, whatever `pick` read before", async () => {
    const store = createStore<{ version: number; a: boolean; b: boolean }>({ a: true, b: false });
    let which: "a" | "b" = "a";
    const part = store.select((s) => s[which]);
    const told: string[] = [];
    part.subscribe(() => told.push("one"));
    const off = part.subscribe(() => told.push("two"));
    which = "b";
    expect(part.get()).toBe(false);
    // The part becomes what it was for the other choice: news to who read `false`.
    store.commit({ b: true });
    await tick();
    expect(told).toEqual(["one", "two"]);
    expect(part.get()).toBe(true);
    off();
    // Read before the listeners are told: they hear of it all the same.
    store.commit({ b: false });
    expect(part.get()).toBe(false);
    await tick();
    expect(told).toEqual(["one", "two", "one"]);
  });
});

describe("select", () => {
  it("tells a function that is subscribed twice twice, and one end leaves the other", async () => {
    const store = make();
    const part = store.select((s) => s.b);
    let told = 0;
    const listener = () => {
      told++;
    };
    const first = part.subscribe(listener);
    part.subscribe(listener);
    store.commit({ b: "y" });
    await tick();
    expect(told).toBe(2);
    first();
    store.commit({ b: "z" });
    await tick();
    expect(told).toBe(3);
  });
});
