// SPDX-License-Identifier: MIT OR Apache-2.0
// What every wrapper does with its element (docs/plan.md D219), on an element of the test's: the
// pages of `tests/frameworks.spec.ts` drive the real one through each framework.
import { afterEach, expect, test, vi } from "vitest";
import type { PlaygroundModel } from "@paidia/core/element";
import { attributesOf, Host, type Props, read, type Wiring } from "./host.ts";

const spec: Wiring = {
  tag: "paidia-playground",
  attributes: {
    language: "language",
    tabs: "tabs",
    storage: "storage",
    readOnly: "readonly",
    wrap: "wrap",
    inputs: "inputs",
  },
  booleans: ["readOnly", "wrap"],
  byLanguage: ["wrap"],
  flags: { inputs: "stdin argv" },
  properties: ["tests", "messages"],
  objects: ["storage"],
  events: { onEdit: "playground-change", onCommit: "change", onBind: "playground-bind" },
  value: "value",
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A playground element: the writes it takes, and a model whose code changes as a real one's. */
class Fake extends EventTarget {
  readonly writes: [string, unknown][] = [];
  readonly removed: string[] = [];
  /** The texts that were loaded as foreign ones. */
  readonly foreign: string[] = [];
  readonly defaultValue: string;
  playground: PlaygroundModel | undefined;
  #code: string;
  #listeners = new Set<() => void>();

  constructor(code: string) {
    super();
    this.defaultValue = this.#code = code;
  }
  get value(): string {
    return this.#code;
  }
  /** The element applies every write. */
  set value(text: string) {
    this.writes.push(["value", text]);
    this.change(text, "site");
  }
  set tests(value: unknown) {
    this.writes.push(["tests", value]);
  }
  set messages(value: unknown) {
    this.writes.push(["messages", value]);
  }
  set storage(value: unknown) {
    this.writes.push(["storage", value]);
  }
  removeAttribute(name: string): void {
    this.removed.push(name);
  }
  tell(type: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
  bind(provenance = "site"): void {
    const code = () => this.#code;
    this.playground = {
      get code() {
        return code();
      },
      provenance,
      loadText: (text: string) => {
        this.foreign.push(text);
        this.change(text, "site");
      },
      select: () => ({}),
      subscribe: (listener: () => void) => {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
      },
    } as unknown as PlaygroundModel;
    this.tell("playground-bind", { playground: this.playground });
  }
  /** A change of the code: with an event by `by`, or none, as a script's write or a stored text. */
  change(text: string, by?: "site" | "reader"): void {
    if (text === this.#code) return;
    this.#code = text;
    if (by) this.tell("playground-change", { code: text, by, changes: [] });
    for (const listener of this.#listeners) listener();
  }
}

/** A component with `props`; `heard` is what it told, a change as its text and whose it was. */
function wrap(props: Props, code = "one") {
  const el = new Fake(code);
  const heard: unknown[] = [];
  const host = new Host(el as unknown as Element, spec, props, (name, first, second) => {
    const by = (second as { by?: string }).by;
    heard.push(name === "onBind" ? name : [name, first, ...(by ? [by] : [])]);
  });
  const stop = host.start();
  const written = () => el.writes.filter(([name]) => name === "value").map(([, text]) => text);
  return { el, host, stop, heard, written };
}

test("a text the component gives back within a second is an echo; any other is the page's, and is written", () => {
  vi.useFakeTimers({ toFake: ["performance"] });
  const { el, host, written } = wrap({ value: "one" });
  el.bind();
  for (const text of ["a", "ab", "abc"]) el.change(text, "reader");
  // A slow page gives back what the reader has typed over.
  host.give({ value: "a" });
  host.give({ value: "ab" });
  expect(el.value).toBe("abc");
  // A page that refuses a text: what it had before is news again, for the echo is spent.
  host.give({ value: "a" });
  expect(written()).toEqual(["a"]);
  expect(el.value).toBe("a");
  // The page's own text wins over what it was told and had not given back.
  el.change("ax", "reader");
  host.give({ value: "ay" });
  host.give({ value: "ax" });
  expect(written()).toEqual(["a", "ay", "ax"]);
  // A page that only listens gave nothing back: a second later, a text that it was told is its own,
  // and so is the next, though the one before was taken for an echo.
  for (const text of ["b", "bc", "bcd"]) el.change(text, "reader");
  host.give({ value: "b" });
  expect(el.value).toBe("bcd");
  vi.advanceTimersByTime(1000);
  host.give({ value: "bc" });
  expect(el.value).toBe("bc");
});

test("a binding that took the text at once has nothing to give back: every text it gives is written", () => {
  const { el, host, written } = wrap({ value: "one" });
  el.bind();
  for (const text of ["a", "ab"]) {
    el.change(text, "reader");
    host.held(text);
    host.give({ value: text });
  }
  // The page's undo, at once.
  host.give({ value: "a" });
  expect(written()).toEqual(["a"]);
});

test("what the component makes of a foreign text that it was just told stays foreign; a later text is the page's", () => {
  vi.useFakeTimers({ toFake: ["performance"] });
  const { el, host, written } = wrap({ value: "one" });
  el.change("from\ta link");
  el.bind("foreign");
  // The page tidies what it is told.
  host.give({ value: "from a link" });
  expect([el.foreign, written()]).toEqual([["from a link"], []]);
  el.change("from\tanother", "reader");
  vi.advanceTimersByTime(1000);
  host.give({ value: "the page's own" });
  expect([el.foreign, written()]).toEqual([["from a link"], ["the page's own"]]);
});

test("every change the component did not make is told, with whose it was; its own writes are not", () => {
  const { el, host, heard, stop } = wrap({ value: "one" });
  el.bind();
  heard.length = 0;
  host.give({ value: "two" });
  expect(heard).toEqual([]);
  el.change("typed", "reader");
  // `reset()` of a script: by the page, and not by the component.
  el.change("one", "site");
  // No event tells of a program that came from storage or by a script's own write.
  el.change("quiet");
  expect(heard).toEqual([
    ["onEdit", "typed", "reader"],
    ["onEdit", "one", "site"],
    ["onEdit", "quiet", "site"],
  ]);
  el.tell("change");
  expect(heard.at(-1)).toEqual(["onCommit", "quiet"]);
  stop();
  el.change("after", "reader");
  expect(heard).toHaveLength(4);
});

test("a model whose program is not the page's tells it as it comes, and another model is followed", () => {
  const { el, heard } = wrap({ value: "one" });
  el.change("from a link");
  el.bind("foreign");
  expect(heard).toEqual([["onEdit", "from a link", "foreign"], "onBind"]);
  heard.length = 0;
  el.bind();
  el.change("again", "reader");
  expect(heard).toEqual(["onBind", ["onEdit", "again", "reader"]]);
});

test("a property given and then not has its default back; one never given is left alone", () => {
  const { el, host } = wrap({});
  const messages = { run: "Go" };
  host.give({ messages, tabs: ["a", "b"] });
  host.give({ messages: { run: "Go" }, tabs: ["a", "b"] });
  expect(el.writes).toEqual([["messages", messages]]);
  host.give({ messages: null });
  expect(el.writes.slice(1)).toEqual([["messages", undefined]]);
  expect(el.removed).toEqual(["tabs"]);
});

test("a list of words and a flag are attributes; an object goes to the property of its name", () => {
  const provider = { list: () => [] };
  expect(
    attributesOf(spec, { language: "x", tabs: ["a", "b"], storage: "local", readOnly: true }, ""),
  ).toEqual({ language: "x", tabs: "a b", storage: "local", readonly: "" });
  expect(attributesOf(spec, { storage: provider, readOnly: false }, "")).toEqual({});
  // One that a language may say too: a `false` that was given is written (D259).
  for (const [wrapped, text] of [
    [true, ""],
    [false, "false"],
    ["false", "false"],
  ])
    expect(attributesOf(spec, { wrap: wrapped }, "")).toEqual({ wrap: text });
  expect(attributesOf(spec, { wrap: undefined }, "")).toEqual({});
  // A flag with words: alone it is every word, and an empty list is none.
  for (const [inputs, text] of [
    [true, "stdin argv"],
    ["", "stdin argv"],
    ["argv", "argv"],
    [["argv"], "argv"],
    [[], undefined],
    [false, undefined],
  ])
    expect(attributesOf(spec, { inputs }, "")).toEqual(text === undefined ? {} : { inputs: text });
  const { el, host } = wrap({});
  host.give({ storage: provider });
  host.give({ storage: "local" });
  host.give({});
  expect(el.writes).toEqual([
    ["storage", provider],
    ["storage", "local"],
  ]);
});

test("read() gives what the pick of now picks, and the kept value where that is equal", () => {
  let snapshot = { runs: [1, 2] };
  const model = {
    select<T>(pick: (s: typeof snapshot) => T) {
      let kept = pick(snapshot);
      return {
        get: () => {
          const next = pick(snapshot);
          if (JSON.stringify(next) !== JSON.stringify(kept)) kept = next;
          return kept;
        },
        subscribe: () => () => {},
      };
    },
  };
  const pick = (at: number) => (s: typeof snapshot) => ({ run: s.runs[at] });
  const first = read(model, pick(0), undefined);
  expect(first).toEqual({ run: 1 });
  snapshot = { runs: [1, 3] };
  expect(read(model, pick(0), first)).toBe(first);
  expect(read(model, pick(1), first)).toEqual({ run: 3 });
});

test("an output is written once it is defined: the last props alone, and whose they are after them (D225)", async () => {
  const output: Wiring = {
    ...spec,
    tag: "paidia-output",
    attributes: {},
    properties: ["items", "messages", "provenance"],
    objects: [],
    events: {},
  };
  const writes: unknown[] = [];
  const el = { localName: "paidia-output", removeAttribute() {} };
  for (const name of output.properties)
    Object.defineProperty(el, name, { set: (value) => writes.push([name, value]) });
  let define = () => {};
  let defined = false;
  const whenDefined = new Promise<void>((resolve) => {
    define = () => {
      defined = true;
      resolve();
    };
  });
  vi.stubGlobal("customElements", {
    get: () => (defined ? class {} : undefined),
    whenDefined: () => whenDefined,
    upgrade: () => writes.push("upgrade"),
  });
  const host = () => new Host(el as unknown as Element, output, {}, () => {});
  const [first, second] = [host(), host()];
  const [a, b] = [["a"], ["b"]];
  // A framework may run a component's effect twice, each with a host of its own.
  first.give({ items: a, provenance: "site" });
  second.give({ items: a, provenance: "site" });
  second.give({ items: b, messages: a });
  expect(writes).toEqual([]);
  define();
  await whenDefined;
  expect(writes.splice(0)).toEqual([
    "upgrade",
    ["items", b],
    ["messages", a],
    ["provenance", undefined],
  ]);
  // From then on at once, an element made from a template too; the word again with each new list.
  second.give({ items: b, messages: a, provenance: "site" });
  second.give({ items: a, messages: a, provenance: "site" });
  expect(writes).toEqual([
    "upgrade",
    ["provenance", "site"],
    "upgrade",
    ["items", a],
    ["provenance", "site"],
  ]);
});
