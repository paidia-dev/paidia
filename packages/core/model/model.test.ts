/**
 * The model's modules (docs/plan.md D137), each on the kernel's connection over an engine the
 * test drives. What the whole playground does is in `../playground.test.ts`.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EngineState } from "../../kernel/engine.ts";
import type { Item, Manifest } from "../../protocol/index.ts";
import { fakeLanguage, fakeRegistry } from "../kernel-fake.ts";
import { createModel, type Model } from "./model.ts";
import type { PlaygroundOptions } from "./types.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const models: Model[] = [];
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
  workers: [{ id: "w", serves: ["outputs", "lsp"], variants: [] }],
  outputs: [{ id: "run", title: "Output", triggers: ["run"] }],
  examples: [],
  license: "MIT",
} as unknown as Manifest;

/** An engine whose states the test sets; a worker that answers `initialize` and each produce. */
class FakeEngine {
  state: EngineState = { kind: "idle" };
  failure: unknown;
  readonly download = { variant: 0, runtime: "wasm", bytes: 1 };
  readonly remoteWorkers: string[] = [];
  readonly remote = undefined;
  readonly negotiated = { host: [], worker: [] };
  readonly #states = new Set<(state: EngineState) => void>();
  readonly #texts = new Set<(text: string) => void>();
  /** What a produce of `output` answers. */
  items: (output: string) => Item[] = (output) => [{ kind: "text/plain", data: output }];

  readonly channel = {
    send: (text: string) => {
      const { id, method } = JSON.parse(text) as { id?: number; method?: string };
      if (method !== "initialize" || id === undefined) return;
      const answer = JSON.stringify({ jsonrpc: "2.0", id, result: { capabilities: {} } });
      queueMicrotask(() => {
        for (const handler of [...this.#texts]) handler(answer);
      });
    },
    subscribe: (handler: (text: string) => void) => this.#texts.add(handler),
    unsubscribe: (handler: (text: string) => void) => this.#texts.delete(handler),
  };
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
  async produce(params: { output: string }) {
    return { status: "ok", items: this.items(params.output) };
  }
  text(_uri: string): string | undefined {
    return undefined;
  }
  release() {}
  async reset() {}
  close() {
    this.set({ kind: "idle" });
  }
}

let rigs = 0;
function rig(options: Partial<PlaygroundOptions> = {}, manifest = toy) {
  const engine = new FakeEngine();
  const scope = `model-${++rigs}`;
  const language = fakeLanguage({ manifest, engine });
  fakes.set(
    scope,
    fakeRegistry(async () => language),
  );
  const model = createModel({ language: "toy", code: "a", scope, ...options });
  models.push(model);
  return { model, engine };
}

describe("a run's signal", () => {
  it("holds nothing of a run that settled", async () => {
    const { model } = rig();
    const caller = new AbortController();
    for (let i = 0; i < 100; i++) await model.run("run", { signal: caller.signal });
    const aborts = vi.spyOn(AbortController.prototype, "abort");
    caller.abort();
    // The caller's own, and none of the hundred runs'.
    expect(aborts).toHaveBeenCalledOnce();
    aborts.mockRestore();
  });
});
