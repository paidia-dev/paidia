/**
 * The model's engine (`session.ts`, docs/plan.md D137): what the playground's state says of the
 * engine as it restarts, over an engine whose states the test sets.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EngineState } from "../../kernel/engine.ts";
import type { Manifest } from "../../protocol/index.ts";
import { fakeLanguage, fakeRegistry } from "../kernel-fake.ts";
import { createModel, type Model } from "./model.ts";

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
  readonly negotiated = { host: [], worker: [] };
  readonly #states = new Set<(state: EngineState) => void>();
  readonly #texts = new Set<(text: string) => void>();
  /** A worker that answers `initialize`, and says nothing else. */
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
    engine.set({ kind: "restarting", reason: "a worker failed: out of memory" });
    expect(error()).toMatchObject({ code: "worker-failed" });
    engine.set({ kind: "ready", variant: 0 });
    expect(error()).toBeUndefined();
    engine.failure = new Error("a worker failed: out of memory");
    engine.set({ kind: "failed", reason: "a worker failed: out of memory" });
    expect(error()).toMatchObject({ code: "worker-failed" });
    engine.failure = undefined;
    engine.set({ kind: "ready", variant: 0 });
    expect(error()).toBeUndefined();
  });
});
