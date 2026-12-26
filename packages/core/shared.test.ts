/**
 * A playground bound to a shared document (docs/plan.md D192), with Yjs as published: two pages,
 * each with a document of its own, that hear of each other's changes when the test says so.
 */
import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { EngineState } from "../kernel/engine.ts";
import { PlaygroundError } from "../protocol/error.ts";
import type { Manifest } from "../protocol/index.ts";
import { applyTextChanges, diffText } from "./changes.ts";
import { createPlayground, type PlaygroundModel } from "./facade.ts";
import { foreignTexts } from "./foreign-texts.ts";
import { fakeLanguage, fakeRegistry, noStorage } from "./kernel-fake.ts";
import { bindShared, type SharedParts } from "./shared.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const manifest = {
  manifest: 1,
  id: "toy",
  name: "Toy",
  version: "1",
  aliases: [],
  extensions: [".toy"],
  grammar: { scopeName: "source.toy", path: "g.json" },
  workers: [{ id: "w", serves: ["outputs"], variants: [] }],
  outputs: [{ id: "run", title: "Output", triggers: ["run"] }],
  examples: [],
  license: "MIT",
} as unknown as Manifest;

/** An engine whose every run gives `result`. */
class FakeEngine {
  state: EngineState = { kind: "idle" };
  result = { status: "ok", items: [{ kind: "text/plain", data: "3" }] };
  readonly download = { variant: 0, runtime: "wasm", bytes: 1 };
  readonly negotiated = { host: [] as string[], worker: [] as string[] };
  readonly remoteWorkers: string[] = [];
  readonly remote = undefined;
  readonly #states = new Set<(state: EngineState) => void>();
  readonly #messages = new Set<(text: string) => void>();
  /** Answers `initialize`, which a run needs first. */
  readonly channel = {
    send: (text: string) => {
      const { id, method } = JSON.parse(text) as { id?: number; method?: string };
      if (method !== "initialize") return;
      const answer = JSON.stringify({ jsonrpc: "2.0", id, result: { capabilities: {} } });
      queueMicrotask(() => this.#messages.forEach((hear) => void hear(answer)));
    },
    subscribe: (hear: (text: string) => void) => this.#messages.add(hear),
    unsubscribe: (hear: (text: string) => void) => this.#messages.delete(hear),
  };
  onState(hear: (state: EngineState) => void) {
    this.#states.add(hear);
    return () => this.#states.delete(hear);
  }
  stuck() {
    return false;
  }
  downloadOf() {
    return this.download;
  }
  async activate() {
    this.state = { kind: "ready", variant: 0 };
    for (const hear of this.#states) hear(this.state);
  }
  async produce() {
    return this.result;
  }
  text() {
    return undefined;
  }
  release() {}
  async reset() {}
  close() {}
}

let pages = 0;
const open: PlaygroundModel[] = [];
/** A page: its document, its engine and its playground, whose own code is `code`. */
async function page(code = "own()", options: object = {}) {
  const doc = new Y.Doc();
  const engine = new FakeEngine();
  const scope = `page-${++pages}`;
  const language = fakeLanguage({ manifest, engine });
  fakes.set(
    scope,
    fakeRegistry(async () => language),
  );
  const pg = createPlayground({ language: "toy", code, scope, ...options });
  open.push(pg);
  await pg.ready;
  const bind = (parts: (doc: Y.Doc) => SharedParts = both) => bindShared(pg, parts(doc));
  return { doc, engine, pg, bind, text: doc.getText("code"), map: doc.getMap("outputs") };
}
type Page = Awaited<ReturnType<typeof page>>;
const both = (doc: Y.Doc) => ({ code: doc.getText("code"), outputs: doc.getMap("outputs") });

/** Each page hears of what the others did. */
async function meet(...pages: Page[]): Promise<void> {
  // What the site sets is told a microtask later.
  await Promise.resolve();
  for (const { doc: from } of pages)
    for (const { doc: to } of pages)
      Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)), "wire");
  await shown();
}

/** Once a page shows what its document holds. */
const shown = () => new Promise((resolve) => setTimeout(resolve));

afterEach(() => {
  for (const pg of open.splice(0)) pg.dispose();
  foreignTexts.clear();
});

const refused = expect.objectContaining({ code: "foreign-code" });

describe("the code of a shared document", () => {
  it("is the shared text from the start, an empty one too, and the binding writes nothing there", async () => {
    const [a, b, c] = [await page(), await page(), await page("x()")];
    a.text.insert(0, "x()");
    await meet(a, b, c);
    for (const { bind } of [a, b, c]) bind();
    expect([a.pg.code, b.pg.code, c.pg.code]).toEqual(["x()", "x()", "x()"]);
    // Somebody else's text, but for the page whose own code it is.
    expect([b.pg.provenance, c.pg.provenance]).toEqual(["foreign", "site"]);
    expect(Y.encodeStateVector(b.doc)).toEqual(Y.encodeStateVector(a.doc));

    const empty = await page();
    empty.bind();
    expect([empty.pg.code, empty.pg.provenance]).toEqual(["", "site"]);
    expect(empty.text.toString()).toBe("");
  });

  it("follows the reader and the site here, and somebody else there, whose text is foreign", async () => {
    const [a, b] = [await page("x()"), await page("x()")];
    a.text.insert(0, "x()");
    await meet(a, b);
    a.bind();
    b.bind();
    a.pg.applyChanges([{ from: 2, to: 2, insert: "1" }], { provenance: "reader" });
    expect([a.pg.code, a.pg.provenance]).toEqual(["x(1)", "reader"]);
    await meet(a, b);
    expect([b.pg.code, b.pg.provenance]).toEqual(["x(1)", "foreign"]);
    await expect(a.pg.run()).resolves.toMatchObject({ outputs: { run: { status: "ok" } } });
    await expect(b.pg.run()).rejects.toEqual(refused);
    // The site's own write, which no event tells of, and Reset.
    b.pg.code = "y()";
    await meet(a, b);
    expect([a.pg.code, a.pg.provenance]).toEqual(["y()", "foreign"]);
    await a.pg.reset();
    await meet(a, b);
    expect(b.pg.code).toBe("x()");
  });

  it("is one in every page whatever they do at the same time", async () => {
    const piece = fc.string({ unit: fc.constantFrom("a", "b", "\n"), maxLength: 4 });
    const edit = fc.record({
      page: fc.nat(1),
      by: fc.constantFrom("reader", "site", "document", "nobody"),
      from: fc.nat(),
      to: fc.nat(),
      insert: fc.oneof(piece, fc.constant("a\r\nb")),
    });
    await fc.assert(
      fc.asyncProperty(fc.array(edit, { maxLength: 12 }), async (edits) => {
        const pages = [await page("ab"), await page("ab")] as const;
        pages[0].text.insert(0, "ab");
        await meet(...pages);
        for (const { bind } of pages) bind();
        for (const { page, by, insert, ...at } of edits) {
          const { pg, text } = pages[page as 0 | 1];
          const place = (held: string) => {
            const [from = 0, to = 0] = [at.from, at.to]
              .map((n) => n % (held.length + 1))
              .sort((x, y) => x - y);
            return { from, to, insert };
          };
          if (by === "reader") pg.applyChanges([place(pg.code)], { provenance: "reader" });
          else if (by === "site") pg.code = applyTextChanges(pg.code, [place(pg.code)]);
          else if (by === "document") {
            const { from, to } = place(text.toString());
            text.delete(from, to - from);
            text.insert(from, insert);
          } else await meet(...pages);
          await Promise.resolve();
          expect(pg.code).toBe(text.toString().replace(/\r\n?/g, "\n"));
        }
        await meet(...pages);
        expect(pages[0].text.toString()).toBe(pages[1].text.toString());
        expect(pages[0].pg.code).toBe(pages[1].pg.code);
      }),
      { numRuns: 60 },
    );
  });

  it("stands when a link or the store has a program of its own", async () => {
    let answer = () => {};
    const late = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const a = await page("x()", {
      storageKey: "k",
      storage: {
        ...noStorage(),
        load: async () => {
          await late;
          return { language: "toy", files: [{ name: "main", text: "stored()" }] };
        },
      },
    });
    a.text.insert(0, "x()");
    a.bind();
    answer();
    await vi.waitFor(() => a.pg.feature("storage"));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect([a.pg.code, a.text.toString()]).toEqual(["x()", "x()"]);
  });

  it("is let go by the function that `bindShared()` gives", async () => {
    const a = await page("x()");
    a.text.insert(0, "x()");
    const unbind = a.bind();
    unbind();
    a.text.insert(0, "their ");
    a.pg.applyChanges(diffText("x()", "x(1)"), { provenance: "reader" });
    await a.pg.run();
    await Promise.resolve();
    expect([a.pg.code, a.text.toString(), a.map.size]).toEqual(["x(1)", "their x()", 0]);
    // A playground disposed first does not break the document's other listeners.
    a.bind();
    a.pg.dispose();
    expect(() => a.text.insert(0, "more ")).not.toThrow();
  });
});

describe("the outputs of a shared document", () => {
  it("are the last run's of anybody, foreign on every page but the one that ran it", async () => {
    const [a, b, late] = [await page("x()"), await page("x()"), await page("x()")];
    const outputs = (doc: Y.Doc) => ({ outputs: doc.getMap("outputs") });
    a.bind(outputs);
    b.bind(outputs);
    await a.pg.run();
    await meet(a, b, late);
    late.bind(outputs);
    await shown();
    expect(a.pg.output("run")).toMatchObject({ status: "ok", items: [{ data: "3" }] });
    expect(a.pg.output("run").foreign).not.toBe(true);
    const theirs = { status: "ok", items: [{ data: "3" }], foreign: true };
    expect(b.pg.output("run")).toMatchObject(theirs);
    expect(late.pg.output("run")).toMatchObject(theirs);
    // Of the same code, so it is not stale.
    expect(b.pg.isStale(b.pg.output("run"))).toBe(false);

    // A run that ends with no result leaves the last one.
    b.engine.result = { status: "cancelled", items: [] };
    await b.pg.run();
    await meet(a, b);
    expect(a.pg.output("run")).toMatchObject({ status: "ok", items: [{ data: "3" }] });
  });

  it("are foreign whatever a result says of itself, and what is none is not shown", async () => {
    const a = await page("x()");
    a.bind();
    const said = { snapshot: 1, output: "run", language: "toy", status: "ok", foreign: false };
    a.map.set("run", { ...said, items: [{ kind: "text/plain", data: "theirs" }] });
    await shown();
    expect(a.pg.output("run")).toMatchObject({ foreign: true, items: [{ data: "theirs" }] });
    for (const wrong of [null, "text", 3, [], { ...said, items: "none" }, new Y.Text("t")])
      a.map.set("run", wrong);
    await shown();
    expect(a.pg.output("run")).toMatchObject({ items: [{ data: "theirs" }] });
    // Nor does what it says of itself keep it on the page once it is deleted.
    const odd = await page("x()");
    odd.bind((doc) => ({ outputs: doc.getMap("outputs") }));
    odd.map.set("run", {
      ...said,
      foreign: "no",
      items: [{ kind: "text/plain", data: "odd" }],
      code: "x()",
    });
    await shown();
    expect(odd.pg.output("run")).toMatchObject({ foreign: true, items: [{ data: "odd" }] });
    odd.map.delete("run");
    await shown();
    await odd.pg.reset();
    expect(odd.pg.output("run")).toMatchObject({ status: "idle", items: [] });
  });

  it("are empty on every page once their result is taken out of the map", async () => {
    const [a, b] = [await page("x()"), await page("x()")];
    for (const one of [a, b]) one.bind((doc) => ({ outputs: doc.getMap("outputs") }));
    await a.pg.run();
    b.map.set("none", "no output has this name");
    await meet(a, b);
    const warn = vi.spyOn(console, "warn");
    b.map.delete("none");
    const result = b.map.get("run");
    b.map.delete("run");
    await meet(a, b);
    for (const { pg } of [a, b]) {
      expect(pg.output("run")).toMatchObject({ status: "idle", items: [] });
      pg.reset();
      expect(pg.output("run")).toMatchObject({ status: "idle", items: [] });
    }
    b.map.set("run", result);
    await meet(a, b);
    await a.pg.reset();
    expect(a.pg.output("run")).toMatchObject({ status: "ok", items: [{ data: "3" }] });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  /** Two pages on one map, where `a` has run once for each of `said`, and `b` has seen each result. */
  async function afterRuns(...said: string[]) {
    const [a, b] = [await page("x()"), await page("x()")];
    for (const one of [a, b]) one.bind((doc) => ({ outputs: doc.getMap("outputs") }));
    const run = async (data: string) => {
      a.engine.result = { status: "ok", items: [{ kind: "text/plain", data }] };
      await a.pg.run();
      await meet(a, b);
    };
    for (const data of said) await run(data);
    return { a, b, run };
  }

  it("show after a Reset what the map holds, and nothing that it held before", async () => {
    const { a, b } = await afterRuns("first", "second");
    await b.pg.reset();
    expect(b.pg.output("run")).toMatchObject({ status: "ok", items: [{ data: "second" }] });
    // The page whose own run came after the other's.
    await b.pg.run();
    await meet(a, b);
    await b.pg.reset();
    expect(b.pg.output("run")).toMatchObject({ status: "idle", items: [] });
    b.map.delete("run");
    await meet(a, b);
    for (const { pg } of [a, b]) {
      await pg.reset();
      expect(pg.output("run")).toMatchObject({ status: "idle", items: [] });
    }
  });

  it("change once for a result that takes another's place, and keep none that Reset would bring back", async () => {
    const { b, run } = await afterRuns("first");
    const heard: unknown[] = [];
    b.pg.subscribe(() => heard.push(b.pg.output("run").items.length));
    await run("second");
    expect(new Set(heard)).toEqual(new Set([1]));
    // An own run that gave nothing is the map's result all the same.
    vi.spyOn(b.engine, "produce").mockRejectedValueOnce(new PlaygroundError("timeout", "too long"));
    await b.pg.run();
    expect(b.map.get("run")).toMatchObject({ status: "timeout" });
    await b.pg.reset();
    expect(b.pg.output("run")).toMatchObject({ status: "idle", items: [] });
  });

  it("show a result that came during a run once that ends with none, also where Run was pressed again", async () => {
    const { b, run } = await afterRuns("first");
    const ends: (() => void)[] = [];
    vi.spyOn(b.engine, "produce").mockImplementation(async () => {
      await new Promise<void>((resolve) => ends.push(resolve));
      return { status: "cancelled", items: [] };
    });
    b.pg.run();
    await vi.waitFor(() => expect(ends).toHaveLength(1));
    await run("second");
    const mine = b.pg.run();
    await shown();
    expect(b.pg.output("run")).toMatchObject({ status: "running", items: [{ data: "first" }] });
    mine.cancel();
    await vi.waitFor(() => {
      for (const end of ends) end();
      expect(b.pg.output("run")).toMatchObject({ status: "ok", items: [{ data: "second" }] });
    });
  });
});

it("refuses what is no part of a document", async () => {
  const { pg, doc } = await page();
  for (const [parts, says] of [
    [{}, "expected one of the two"],
    [{ text: doc.getText("code") }, "expected one of the two"],
    [{ code: "x()" }, "{ code }"],
    [{ code: new Y.Text() }, "{ code }"],
    [{ outputs: new Map() }, "{ outputs }"],
  ] as const) {
    const bind = () => bindShared(pg, parts as SharedParts);
    expect(bind).toThrow(TypeError);
    expect(bind).toThrow(says);
  }
});
