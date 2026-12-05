/**
 * Foreign code on a page whose sandbox lists a network (docs/plan.md D105): it runs in an
 * engine of its own, opened at the default sandbox, never in the page's.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Manifest } from "../protocol/index.ts";
import { configure } from "../kernel/config.ts";
import type { EngineState } from "../kernel/engine.ts";
import { createPlayground } from "./playground.ts";
import type { Language, Registry } from "../kernel/registry.ts";
import { encodeProgram } from "./storage.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  configure({ sandbox: { network: [] } });
});

class FakeEngine {
  state: EngineState = { kind: "idle" };
  readonly produced: string[] = [];
  closed = 0;
  readonly listeners = new Set<(s: EngineState) => void>();
  readonly download = { variant: 0, runtime: "wasm", bytes: 1 };
  negotiated = { host: [] as string[], worker: [] as string[] };
  /** No worker runs on a remote here (D93). */
  readonly remoteWorkers: string[] = [];
  readonly remote = undefined;
  readonly channel = { send: () => {}, subscribe: () => {}, unsubscribe: () => {} };
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
  onState(h: (s: EngineState) => void) {
    this.listeners.add(h);
    return () => this.listeners.delete(h);
  }
  set(state: EngineState) {
    this.state = state;
    for (const h of [...this.listeners]) h(state);
  }
  async activate() {
    this.set({ kind: "ready", variant: 0 });
  }
  async produce(params: { output: string }) {
    this.produced.push(params.output);
    return { status: "ok", items: [{ kind: "text/plain", data: this.name }] };
  }
  release() {}
  async reset() {}
  close() {
    this.closed++;
    this.set({ kind: "idle" });
  }
}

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

/** A registry of one package whose engine is `engine`; `foreign()` makes one with its own. */
function fake(name: string, made: FakeEngine[]): Registry {
  const engine = new FakeEngine(name);
  made.push(engine);
  const language = {
    manifest,
    base: new URL("https://example.test/pg/toy/"),
    grammarData: { name: "toy", scopeName: "source.toy", patterns: [] },
    grammar: "toy",
    engine,
    client: async () => ({ plugin: () => [], sync() {}, initializing: Promise.resolve() }),
  } as unknown as Language;
  let held = 0;
  return {
    language: async () => language,
    hold: () => {
      held++;
      return () => held--;
    },
    holders: () => held,
    foreign: () => fake(`${name}/foreign`, made),
  } as unknown as Registry;
}

const link = async (text: string) => {
  const packed = await encodeProgram({ language: "toy", files: [{ name: "main", text }] });
  vi.stubGlobal("location", { href: "https://site.test/", hash: `#pg.a=${packed}` });
};

const output = async (pg: ReturnType<typeof createPlayground>) => {
  const result = await pg.run(undefined, { by: "reader" });
  return (result.outputs["run"]?.items?.[0] as { data: string } | undefined)?.data;
};

describe("foreign code on a page with a network list (D105)", () => {
  it("runs a share link's program in an engine of its own, and the page's code in the page's", async () => {
    configure({ sandbox: { network: ["https://api.example.org"] } });
    await link("evil()");
    const engines: FakeEngine[] = [];
    const registry = fake("page", engines);
    const pg = createPlayground({ language: "toy", code: "ok()", registry, share: "a" });
    await pg.ready;
    await vi.waitFor(() => expect(pg.provenance).toBe("foreign"));
    expect(await output(pg)).toBe("page/foreign");
    // The page's engine ran nothing of the stranger's.
    expect(engines[0]?.produced).toEqual([]);
    expect(engines[1]?.produced).toEqual(["run"]);
    // The site's own code goes back to the page's engine.
    pg.code = "site()";
    await vi.waitFor(() => expect(pg.provenance).toBe("page"));
    await vi.waitFor(async () => expect(await output(pg)).toBe("page"));
    expect(engines[0]?.produced).toEqual(["run"]);
    pg.dispose();
  });

  it("moves code to the foreign engine when a collaborator's change makes it foreign", async () => {
    configure({ sandbox: { network: ["https://api.example.org"] } });
    const engines: FakeEngine[] = [];
    const pg = createPlayground({ language: "toy", code: "a()", registry: fake("page", engines) });
    await pg.ready;
    expect(await output(pg)).toBe("page");
    pg.applyChanges([{ from: 0, to: 1, insert: "b" }]);
    expect(pg.provenance).toBe("foreign");
    await vi.waitFor(async () => expect(await output(pg)).toBe("page/foreign"));
    pg.dispose();
  });

  it("uses the page's engine for foreign code when the page lists no network: nothing to separate", async () => {
    await link("evil()");
    const engines: FakeEngine[] = [];
    const pg = createPlayground({
      language: "toy",
      code: "ok()",
      registry: fake("page", engines),
      share: "a",
    });
    await pg.ready;
    await vi.waitFor(() => expect(pg.provenance).toBe("foreign"));
    expect(await output(pg)).toBe("page");
    expect(engines).toHaveLength(1);
    pg.dispose();
  });
});
