/**
 * Foreign code on a page whose sandbox lists a network (docs/plan.md D105): it runs in an
 * engine of its own, opened at the default sandbox, never in the page's.
 */
import { readerToken } from "../kernel/node.ts";
import type { Model } from "./model/model.ts";
import { Admission } from "../kernel/admit.ts";
import type { By } from "../kernel/index.ts";
import { type CorePort, coreFeature } from "./model/core-port.ts";
import type { FeatureHost } from "./model/feature.ts";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Manifest } from "../protocol/index.ts";
import { configure } from "../kernel/config.ts";
import type { EngineState } from "../kernel/engine.ts";
import { createPlayground } from "./facade.ts";
import { encodeProgram } from "./storage.ts";
import { type FakeRegistry, fakeLanguage, fakeRegistry } from "./kernel-fake.ts";

/** Stands for the reader's press under Node (D115). */
const reader = readerToken();

// The kernel's connection and admission run for real, over the registry each test registers.
const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));
let scopes = 0;
/** A scope whose registry is `registry`, for `createPlayground`. */
const scoped = (registry: FakeRegistry) => {
  const scope = `test-${++scopes}`;
  fakes.set(scope, registry);
  return scope;
};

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
  downloadOf() {
    return this.download;
  }
  negotiated = { host: [] as string[], worker: [] as string[] };
  /** No worker runs on a remote here (D93). */
  readonly remoteWorkers: string[] = [];
  readonly remote = undefined;
  /** Answers the host's `initialize`, which a run needs first, and nothing else. */
  readonly #handlers = new Set<(text: string) => void>();
  readonly channel = {
    send: (text: string) => {
      const message = JSON.parse(text) as { id?: number; method?: string };
      if (message.method === "initialize" && message.id !== undefined)
        queueMicrotask(() => {
          const answer = JSON.stringify({
            jsonrpc: "2.0",
            id: message.id,
            result: { capabilities: {} },
          });
          for (const handler of [...this.#handlers]) handler(answer);
        });
    },
    subscribe: (handler: (text: string) => void) => this.#handlers.add(handler),
    unsubscribe: (handler: (text: string) => void) => this.#handlers.delete(handler),
  };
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
  /** The text the workers hold of a document: none tracked here. */
  text(_uri: string): string | undefined {
    return undefined;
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
function fake(name: string, made: FakeEngine[]): FakeRegistry {
  const engine = new FakeEngine(name);
  made.push(engine);
  const language = fakeLanguage({ manifest, engine });
  return fakeRegistry(
    async () => language,
    () => fake(`${name}/foreign`, made),
  );
}

const link = async (text: string) => {
  const packed = await encodeProgram({ language: "toy", files: [{ name: "main", text }] });
  vi.stubGlobal("location", { href: "https://site.test/", hash: `#pg.a=${packed}` });
};

const output = async (pg: ReturnType<typeof createPlayground>) => {
  const result = await pg.run(undefined, { by: reader });
  return (result.outputs["run"]?.items?.[0] as { data: string } | undefined)?.data;
};

describe("foreign code in an engine of its own (D105, D115)", () => {
  it("runs a share link's program in an engine of its own, and the page's code in the page's", async () => {
    configure({ sandbox: { network: ["https://api.example.org"] } });
    await link("evil()");
    const engines: FakeEngine[] = [];
    const scope = scoped(fake("page", engines));
    const pg = createPlayground({ language: "toy", code: "ok()", scope, share: "a" });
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
    const scope = scoped(fake("page", engines));
    const pg = createPlayground({ language: "toy", code: "a()", scope });
    await pg.ready;
    expect(await output(pg)).toBe("page");
    pg.applyChanges([{ from: 0, to: 1, insert: "b" }]);
    expect(pg.provenance).toBe("foreign");
    await vi.waitFor(async () => expect(await output(pg)).toBe("page/foreign"));
    pg.dispose();
  });

  it("runs foreign code in an engine of its own on every page, the default sandbox's included (D109 row 7)", async () => {
    await link("evil()");
    const engines: FakeEngine[] = [];
    const pg = createPlayground({
      language: "toy",
      code: "ok()",
      scope: scoped(fake("page", engines)),
      share: "a",
    });
    await pg.ready;
    await vi.waitFor(() => expect(pg.provenance).toBe("foreign"));
    expect(await output(pg)).toBe("page/foreign");
    expect(engines).toHaveLength(2);
    expect(engines[0]?.produced).toEqual([]);
    pg.dispose();
  });

  it("admits the reader's press for this run before any hook sees the start (D115, D137)", async () => {
    await link("evil()");
    const engines: FakeEngine[] = [];
    const pg = createPlayground({
      language: "toy",
      code: "a()",
      scope: scoped(fake("a", engines)),
      share: "a",
    });
    const other = createPlayground({
      language: "toy",
      code: "b()",
      scope: scoped(fake("b", engines)),
      share: "a",
    });
    await Promise.all([pg.ready, other.ready]);
    await vi.waitFor(() =>
      expect([pg.provenance, other.provenance]).toEqual(["foreign", "foreign"]),
    );
    const press = readerToken();
    // In order: each line of connections that looked at the press and whether it got it, or a hook.
    const seen: ({ line: Admission; got: boolean } | "hook")[] = [];
    const original = Admission.prototype.press;
    vi.spyOn(Admission.prototype, "press").mockImplementation(function (this: Admission, by) {
      const found = original.call(this, by);
      if (by === press) seen.push({ line: this, got: found !== undefined });
      return found;
    });
    // What each hook's call of the other playground's run() came to.
    const passed: Promise<unknown>[] = [];
    const pass = (by: unknown) => {
      seen.push("hook");
      passed.push(
        (async () => other.run(undefined, { by: by as By }))().then(
          () => "ran",
          (error: unknown) => error,
        ),
      );
    };
    const model = pg as unknown as Model;
    // A site's feature hands on all it is given: a `by` if it had one, else the kind.
    model.use({
      name: "acme.pass",
      install(host) {
        host.hold((start) => {
          pass(Reflect.get(start, "by") ?? start.kind);
          return false;
        });
        host.run.beforeRun(pass);
      },
    });
    // A feature of the core's own is given the press itself (`remote`, `autorun`).
    model.use(
      coreFeature({
        name: "corepass",
        install(_host: FeatureHost, core: CorePort) {
          core.hold(({ by }) => {
            if (by !== "auto") pass(by);
            return false;
          });
        },
      }),
    );
    await pg.run(undefined, { by: press });
    const outcomes = await Promise.all(passed);
    vi.restoreAllMocks();
    const first = seen.indexOf("hook");
    expect(first).toBeGreaterThan(0);
    // This run's line took the press first, before any hook ran.
    const line = (seen[0] as { line: Admission }).line;
    expect(seen.slice(0, first)).toEqual(
      Array.from({ length: first }, () => ({ line, got: true })),
    );
    // A site's hook has no press to pass: "reader" is no `by`.
    expect(outcomes).toContainEqual(
      expect.objectContaining({ message: expect.stringMatching(/is gone/) }),
    );
    // The other playground's line looks at the press only after a hook of the core's own handed it
    // on: never first, so it never claims it from this run. (The reader token of the kernel's Node
    // entry is not claimed per line, as a browser's event is, so whether it got it is not asked.)
    const lines = seen.filter((s) => s !== "hook");
    expect(lines.some((s) => s.line !== line)).toBe(true);
    expect(seen.slice(0, first).every((s) => s !== "hook" && s.line === line)).toBe(true);
    pg.dispose();
    other.dispose();
  });

  it("tells a site's feature the kind of a start, never the reader's press to pass on (D123, D137)", async () => {
    await link("evil()");
    const engines: FakeEngine[] = [];
    const pg = createPlayground({
      language: "toy",
      code: "a()",
      scope: scoped(fake("a", engines)),
      share: "a",
    });
    await pg.ready;
    await vi.waitFor(() => expect(pg.provenance).toBe("foreign"));
    // What each hook of a site's feature is given.
    const seen: unknown[] = [];
    // The facade is the model: a feature `configure({ features })` gives installs as this one does.
    (pg as unknown as Model).use({
      name: "acme.look",
      install(host) {
        host.hold((start) => {
          seen.push(start);
          return false;
        });
        host.run.beforeRun((kind) => void seen.push(kind));
      },
    });
    const press = readerToken();
    await pg.run(undefined, { by: press });
    expect(seen).toContainEqual({ kind: "reader", check: false });
    expect(seen).toContain("reader");
    for (const given of seen)
      if (typeof given === "object") {
        expect(Object.keys(given as object).sort()).toEqual(["check", "kind"]);
        expect(Object.isFrozen(given)).toBe(true);
      }
    expect(seen).not.toContain(press);
    pg.dispose();
  });
});
