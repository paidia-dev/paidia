/**
 * The model's engine (`session.ts`, docs/plan.md D137): what the playground's state says of the
 * engine as it restarts, over an engine whose states the test sets.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SkippedVariant } from "../../data/snapshot.ts";
import type { EngineState } from "../../kernel/engine.ts";
import { readerToken } from "../../kernel/node.ts";
import { type Manifest, PlaygroundError } from "../../protocol/index.ts";
import type { EditorAdapter } from "../editor.ts";
import { createPlayground } from "../facade.ts";
import { fakeLanguage, fakeRegistry } from "../kernel-fake.ts";
import { coreFeature } from "./core-port.ts";
import { createModel } from "./model.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const models: { dispose(): void }[] = [];
afterEach(() => {
  for (const m of models.splice(0)) m.dispose();
});

const toy = {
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

/** An engine whose states the test sets; a run answers at once. */
class FakeEngine {
  state: EngineState = { kind: "idle" };
  failure: unknown;
  readonly download = { variant: 0, runtime: "wasm", bytes: 1 };
  readonly remoteWorkers: string[] = [];
  readonly remote = undefined;
  /** The features its worker names once it runs. */
  names: readonly string[] = [];
  get negotiated() {
    return { host: [], worker: this.state.kind === "ready" ? this.names : [] };
  }
  readonly #states = new Set<(state: EngineState) => void>();
  readonly #texts = new Set<(text: string) => void>();
  /** The texts the worker was told, the latest last. */
  readonly told: (string | undefined)[] = [];
  /** A worker that answers `initialize`, and says nothing else. */
  readonly channel = {
    send: (text: string) => {
      const { id, method, params } = JSON.parse(text) as {
        id?: number;
        method?: string;
        params?: { textDocument?: { text?: string }; contentChanges?: { text: string }[] };
      };
      if (method === "textDocument/didOpen") this.told.push(params?.textDocument?.text);
      if (method === "textDocument/didChange") this.told.push(params?.contentChanges?.[0]?.text);
      if (method !== "initialize" || id === undefined) return;
      const answer = JSON.stringify({ jsonrpc: "2.0", id, result: { capabilities: {} } });
      queueMicrotask(() => {
        for (const handler of [...this.#texts]) handler(answer);
      });
    },
    subscribe: (handler: (text: string) => void) => this.#texts.add(handler),
    unsubscribe: (handler: (text: string) => void) => this.#texts.delete(handler),
  };
  stuck() {
    return false;
  }
  downloadOf() {
    return this.download;
  }
  onState(handler: (state: EngineState) => void) {
    this.#states.add(handler);
    return () => this.#states.delete(handler);
  }
  set(state: EngineState) {
    this.state = state;
    for (const handler of [...this.#states]) handler(state);
  }
  async activate() {
    if (this.state.kind !== "ready") this.set({ kind: "ready", variant: 0 });
  }
  async produce() {
    return { status: "ok", items: [] };
  }
  text(): string | undefined {
    return undefined;
  }
  release() {}
  async reset() {}
  close() {
    this.set({ kind: "idle" });
  }
}

describe("a language made ready ahead of the reader (D175)", () => {
  it("asks for what a press of Run would start, and never rejects", async () => {
    const engine = Object.assign(new FakeEngine(), {
      preload: vi.fn(async () => ({ ready: true })),
      onDownload: () => () => {},
    });
    const served = {
      ...toy,
      workers: [{ id: "w", serves: ["outputs", "lsp"], variants: [] }],
    } as unknown as Manifest;
    fakes.set(
      "ahead",
      fakeRegistry(async () => fakeLanguage({ manifest: served, engine })),
    );
    fakes.set(
      "gone",
      fakeRegistry(() => Promise.reject(new Error("no such package"))),
    );
    const of = (scope: string) => createModel({ language: "toy", code: "a", scope });
    const [model, gone] = [of("ahead"), of("gone")];
    models.push(model, gone);
    expect(await model.preload("engine")).toBe(true);
    // The server is the editor's, and this model has none: what a run needs is all there is.
    expect(engine.preload.mock.calls).toEqual([["engine", ["outputs"], expect.any(Function)]]);
    expect(model.state.engine).toBe("idle");
    expect(await gone.preload("files")).toBe(false);
  });
});

describe("the engine's error", () => {
  it("goes when what failed works again: after a restart, and after a start that failed", async () => {
    const engine = new FakeEngine();
    const language = fakeLanguage({ manifest: toy, engine });
    fakes.set(
      "restarts",
      fakeRegistry(async () => language),
    );
    const model = createModel({ language: "toy", code: "a", scope: "restarts" });
    models.push(model);
    await model.run("run");
    const error = () => model.snapshot.state.error;
    // A restart has its own code, whatever caused it: the reason is the kernel's sentence (D226).
    engine.set({ kind: "restarting", reason: "a worker failed: out of memory" });
    expect(error()).toMatchObject({ code: "engine-restarted" });
    engine.set({ kind: "ready", variant: 0 });
    expect(error()).toBeUndefined();
    engine.failure = new PlaygroundError("worker-failed", "a worker failed: out of memory");
    engine.set({ kind: "failed", reason: "a worker failed: out of memory" });
    expect(error()).toBe(engine.failure);
    engine.failure = undefined;
    engine.set({ kind: "ready", variant: 0 });
    expect(error()).toBeUndefined();
  });
});

describe("the text a run evaluates", () => {
  it("is told to the engine the code comes back to, though another sync was under way", async () => {
    const [page, foreign] = [new FakeEngine(), new FakeEngine()];
    const over = (engine: FakeEngine) => {
      const language = fakeLanguage({ manifest: toy, engine });
      return async () => language;
    };
    fakes.set(
      "moves",
      fakeRegistry(over(page), () => fakeRegistry(over(foreign))),
    );
    const model = createModel({ language: "toy", code: "a()", scope: "moves" });
    models.push(model);
    // The reader's first press admits the file too (D179), on an engine that was told nothing yet.
    const files = [{ name: "lib.toy", text: "lib()", provenance: "site" as const }];
    model.use({
      name: "acme.files",
      install: (host) => void host.document.contribute(() => ({ files })),
    });
    await model.run("run");
    model.loadText("theirs()", { provenance: "foreign" });
    await model.run("run", { by: readerToken() });
    model.loadText("b()", { provenance: "site" });
    await model.run("run");
    expect([page.told, foreign.told]).toEqual([["a()", "b()"], ["theirs()"]]);
  });
});

describe("a language server that starts later (D178)", () => {
  const apart = {
    ...toy,
    workers: [...toy.workers, { id: "s", serves: ["lsp"], variants: [] }],
  } as unknown as Manifest;

  it("is not asked for on an engine that the playground left meanwhile, which would look like a failure", async () => {
    const [page, foreign] = [new FakeEngine(), new FakeEngine()];
    const over = (engine: FakeEngine) => async () => fakeLanguage({ manifest: apart, engine });
    fakes.set(
      "leaves",
      fakeRegistry(over(page), () => fakeRegistry(over(foreign))),
    );
    const pg = createPlayground({ language: "toy", code: "a()", scope: "leaves" });
    models.push(pg);
    const host = new EventTarget();
    const editor: Partial<EditorAdapter> = {
      text: () => "a()",
      selection: () => ({ from: 0, to: 0 }),
      setReadOnly: () => {},
      applyRemote: () => {},
      destroy: () => {},
    };
    await pg.attach(host as HTMLElement, { editor: () => editor as EditorAdapter });
    pg.loadText("theirs()", { provenance: "foreign" });
    await pg.run(undefined, { by: readerToken() });
    host.dispatchEvent(new Event("focusin"));
    pg.loadText("a()", { provenance: "site" });
    await pg.feature("lsp");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(pg.state).toMatchObject({ engine: "idle", server: "off" });
  });

  it("is told the files of a foreign text that the reader ran, and the site's own run of it goes on", async () => {
    const foreign = new FakeEngine();
    const over = (engine: FakeEngine) => async () => fakeLanguage({ manifest: apart, engine });
    fakes.set(
      "joins",
      fakeRegistry(over(new FakeEngine()), () => fakeRegistry(over(foreign))),
    );
    const model = createModel({ language: "toy", code: "a()", scope: "joins" });
    models.push(model);
    const files = [{ name: "lib.toy", text: "lib()", provenance: "site" as const }];
    model.use({
      name: "acme.files",
      install: (host) => void host.document.contribute(() => ({ files })),
    });
    model.loadText("theirs()", { provenance: "foreign" });
    await model.run("run", { by: readerToken() });
    expect(await model.run("run")).toMatchObject({ outputs: { run: { status: "ok" } } });
  });
});

describe("a remote's worker that sleeps (D240)", () => {
  it("is news to a session only if it ran when the playground came to it", async () => {
    for (const from of ["asleep", undefined] as const) {
      let tell = () => {};
      let rests: "asleep" | undefined = from;
      const engine = Object.assign(new FakeEngine(), {
        resting: () => rests,
        wake: vi.fn(),
        preload: async () => ({ ready: false }),
        onDownload: (heard: () => void) => {
          tell = heard;
          return () => {};
        },
      });
      const scope = `sleeps-${from}`;
      fakes.set(
        scope,
        fakeRegistry(async () => fakeLanguage({ manifest: toy, engine })),
      );
      const model = createModel({ language: "toy", code: "a", scope });
      models.push(model);
      const slept = vi.fn();
      model.use(coreFeature({ name: "sleeps", install: (_, core) => void core.onSlept(slept) }));
      await model.ready;
      rests = "asleep";
      tell();
      tell();
      expect(slept).toHaveBeenCalledTimes(from ? 0 : 1);
    }
  });

  it("wakes at a key or a press in the editor, until the editor is gone", async () => {
    const wake = vi.fn();
    const engine = Object.assign(new FakeEngine(), {
      remote: { name: "run", host: "run.example.org" },
      resting: () => "asleep",
      wake,
    });
    fakes.set(
      "returns",
      fakeRegistry(async () => fakeLanguage({ manifest: toy, engine })),
    );
    const model = createModel({ language: "toy", code: "a", scope: "returns" });
    models.push(model);
    const host = new EventTarget();
    const editor: Partial<EditorAdapter> = {
      text: () => "a",
      selection: () => ({ from: 0, to: 0 }),
      setReadOnly: () => {},
      applyRemote: () => {},
      destroy: () => {},
    };
    await model.attach(host as HTMLElement, { editor: () => editor as EditorAdapter });
    for (const type of ["keydown", "pointermove", "pointerdown"])
      host.dispatchEvent(new Event(type));
    expect(wake).toHaveBeenCalledTimes(2);
    model.detach();
    host.dispatchEvent(new Event("keydown"));
    expect(wake).toHaveBeenCalledTimes(2);
  });
});

describe("the variant the engine runs (D160)", () => {
  const variant = (extra: object) => ({
    runtime: "js",
    entry: "w.js",
    files: [],
    policy: "eval",
    ...extra,
  });
  const twoVariants = {
    ...toy,
    workers: [
      {
        id: "w",
        serves: ["outputs"],
        variants: [
          variant({ runtime: "wasm", requires: ["threads"] }),
          variant({ lacks: ["one core"] }),
        ],
      },
    ],
  } as unknown as Manifest;

  it("is in the state once the engine is ready: its index, where it runs, what it lacks and what it passed over", async () => {
    const engine = new FakeEngine();
    fakes.set(
      "variant",
      fakeRegistry(async () => fakeLanguage({ manifest: twoVariants, engine })),
    );
    const model = createModel({ language: "toy", code: "a", scope: "variant" });
    models.push(model);
    const seen: unknown[] = [];
    const selected = model.select((s) => s.variant);
    selected.subscribe(() => seen.push(selected.get()));
    await model.ready;
    expect(model.snapshot.variant).toBeUndefined();
    const skipped: SkippedVariant = {
      index: 0,
      kind: "unmet",
      requires: ["threads"],
      reason: "threads: none",
    };
    const { index: _, ...fallback } = skipped;
    engine.set({ kind: "ready", variant: 1, fallbackInfo: fallback, skipped: [skipped] });
    const expected = {
      index: 1,
      where: "browser",
      lacks: ["one core"],
      skipped: [skipped],
    };
    expect(model.snapshot.variant).toEqual(expected);
    await vi.waitFor(() => expect(seen.at(-1)).toEqual(expected));
    // Why the first did not run is the state's too, as for a probe or a refusal.
    expect(model.snapshot.state).toMatchObject({ fallback });
  });

  it("runs on the remote with nothing lacking", async () => {
    const engine = new FakeEngine();
    (engine.remoteWorkers as string[]).push("w");
    fakes.set(
      "variant-remote",
      fakeRegistry(async () => fakeLanguage({ manifest: twoVariants, engine })),
    );
    const model = createModel({ language: "toy", code: "a", scope: "variant-remote" });
    models.push(model);
    await model.ready;
    engine.set({ kind: "ready", variant: 1 });
    expect(model.snapshot.variant).toMatchObject({
      index: 1,
      where: "remote",
      lacks: [],
      skipped: [],
    });
  });

  it("loads the steps feature for a worker that steps on the remote only", async () => {
    const remoteOnly = {
      ...toy,
      workers: [
        {
          id: "w",
          serves: ["outputs"],
          variants: [],
          remote: { build: "a".repeat(64), features: ["steps"] },
        },
      ],
    } as unknown as Manifest;
    const engine = new FakeEngine();
    fakes.set(
      "remote-steps",
      fakeRegistry(async () => fakeLanguage({ manifest: remoteOnly, engine })),
    );
    // The playground, with the core's table of features: `steps` is in once the package is.
    const pg = createPlayground({ language: "toy", code: "a", scope: "remote-steps" });
    models.push(pg);
    await pg.ready;
    expect(pg.snapshot).toHaveProperty("checking", []);
  });
});
