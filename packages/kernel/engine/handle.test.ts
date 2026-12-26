/**
 * The engine's handle (D141): what it answers before the engine's code loads, the freeze before
 * the import, a chunk that failed, and the engine made with what the handle kept.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorCodes, type Manifest, METHOD, NO_CONTEXT } from "../../protocol/index.ts";
import { configure, sandboxSettings } from "../config.ts";
import type { Engine, EngineState } from "../engine.ts";
import { EngineHandle } from "./handle.ts";

/** The chunk's import: each call waits for the test, which settles it. */
const loads = vi.hoisted(
  () => [] as { resolve: (code: unknown) => void; reject: (error: unknown) => void }[],
);
vi.mock("./load.ts", () => ({
  ENGINE_CODE: {
    load: () =>
      new Promise((resolve, reject) => {
        loads.push({ resolve, reject });
      }),
  },
  prepareEngine: () => {},
}));

afterEach(() => {
  loads.length = 0;
});

const manifest = {
  manifest: 1,
  id: "toy",
  name: "Toy",
  version: "1",
  aliases: [],
  extensions: [".toy"],
  grammar: { scopeName: "source.toy", path: "g.json" },
  workers: [
    {
      id: "w",
      serves: ["lsp", "outputs"],
      variants: [
        {
          runtime: "wasm",
          entry: "w.js",
          module: true,
          probes: [],
          files: [{ path: "w.js", sha256: "0".repeat(64), size: 10, compressed: 7 }],
        },
      ],
    },
  ],
  outputs: [{ id: "run", title: "Output", triggers: ["run"] }],
  examples: [],
  license: "MIT",
} as unknown as Manifest;

const base = new URL("https://packages.invalid/");
const uri = "playground:///1/main.toy";
const opened = { textDocument: { uri, languageId: "toy", version: 1, text: "a()" } };

/** An engine that records what it was told. */
function stub() {
  const told: unknown[][] = [];
  const listeners = new Set<(s: EngineState) => void>();
  const engine = {
    state: { kind: "idle" } as EngineState,
    failure: undefined,
    told,
    onArriving: () => () => {},
    onState: (h: (s: EngineState) => void) => {
      listeners.add(h);
      return () => listeners.delete(h);
    },
    sync: (row: { name: string }, params: unknown) => told.push(["sync", row.name, params]),
    keep: (params: unknown, context: unknown) => told.push(["keep", params, context]),
    serve: (row: { name: string }) => {
      told.push(["serve", row.name]);
      return () => told.push(["unserve", row.name]);
    },
    activate: async (roles: unknown) => {
      told.push(["activate", roles]);
      engine.state = { kind: "ready", variant: 0 };
      for (const h of listeners) h(engine.state);
    },
    call: async (row: { name: string }) => told.push(["call", row.name]),
    text: () => "from the engine",
  };
  return engine;
}

function handle(made = stub()) {
  const make = vi.fn(() => made as unknown as Engine);
  return { h: new EngineHandle({ manifest, base, make }), make, made };
}

describe("an engine's handle before its code loads (D141)", () => {
  it("says what Run says, keeps the text and the handlers, and imports nothing", async () => {
    const { h } = handle();
    expect(h.state).toEqual({ kind: "idle" });
    expect(h.download).toEqual({ variant: 0, runtime: "wasm", bytes: 7 });
    expect(h.remoteWorkers).toEqual([]);
    expect(h.negotiated).toEqual({ host: [], worker: [] });
    h.sync(METHOD.didOpen, opened);
    expect(h.text(uri)).toBe("a()");
    h.tell(METHOD.release, { refs: ["r"] });
    const owner = { uri };
    const off = h.serve(METHOD.items, () => {}, owner);
    expect(() => h.serve(METHOD.items, () => {}, owner)).toThrow(/has a handler already/);
    expect(() => h.serve(METHOD.produce as never, () => {}, owner)).toThrow(/not a row/);
    off();
    const input = h.serve(METHOD.input, () => ({ text: "" }) as never, owner);
    expect(h.hostFeatures()).toEqual(["input"]);
    input();
    expect(h.hostFeatures()).toEqual([]);
    // A query that admits nothing is answered as by an engine none of whose workers runs.
    await expect(h.call(METHOD.reset, {})).resolves.toBeNull();
    await expect(h.call(METHOD.hover, {} as never)).rejects.toMatchObject({
      code: ErrorCodes.ServerNotInitialized,
    });
    h.close();
    expect(h.text(uri)).toBeUndefined();
    expect(loads).toHaveLength(0);
  });

  it("judges a variant by its own options, not by what `Object.prototype` holds (D160)", () => {
    const [worker] = manifest.workers;
    const [plain] = worker?.variants ?? [];
    const variants = [{ ...plain, requires: ["threads"] }, plain];
    const threaded = { ...manifest, workers: [{ ...worker, variants }] } as unknown as Manifest;
    const h = new EngineHandle({ manifest: threaded, base, make: vi.fn() });
    const proto = Object.prototype as { isolation?: unknown };
    proto.isolation = { refused: () => undefined };
    try {
      expect(h.download.variant).toBe(1);
    } finally {
      delete proto.isolation;
    }
  });

  it("freezes the sandbox's settings at the first start, before the import ends", async () => {
    const { h } = handle();
    configure({ sandbox: { network: [] } });
    const started = h.activate(["outputs"]);
    expect(loads).toHaveLength(1);
    // A looser setting while the chunk loads is refused; the start keeps what it began with.
    let refused: unknown;
    try {
      configure({ sandbox: { network: ["https://api.example"] } });
    } catch (error) {
      refused = error;
    }
    expect(refused).toMatchObject({ code: "sandbox-frozen" });
    expect(sandboxSettings().network).toEqual([]);
    loads[0]?.resolve({});
    await started;
  });

  it("makes the engine with what it kept: the documents and the handlers", async () => {
    const { h, made, make } = handle();
    // With the files beside it (D179), which the engine is told too.
    const files = [{ name: "lib/x", text: "x" }];
    const context = { firstLine: 0, codeStart: 0, afterLength: 0, files };
    h.sync(METHOD.didOpen, opened, undefined, context);
    const off = h.serve(METHOD.items, () => {}, { uri });
    const states: string[] = [];
    h.onState((s) => states.push(s.kind));
    const started = h.activate(["outputs"]);
    loads[0]?.resolve({ code: true });
    await started;
    expect(make).toHaveBeenCalledWith({ code: true }, undefined);
    expect(made.told).toEqual([
      ["keep", opened, context],
      ["serve", "playground/items"],
      ["activate", ["outputs"]],
    ]);
    expect(states).toEqual(["ready"]);
    expect(h.text(uri)).toBe("from the engine");
    off();
    expect(made.told.at(-1)).toEqual(["unserve", "playground/items"]);
    // A second start loads nothing again.
    await h.activate(["lsp"]);
    expect(loads).toHaveLength(1);
  });

  it("is failed with the reason when the chunk does not load, and the next start loads it again", async () => {
    const { h, make } = handle();
    const states: EngineState[] = [];
    h.onState((s) => states.push(s));
    const first = h.call(METHOD.produce, {} as never);
    loads[0]?.reject(new TypeError("integrity mismatch"));
    await expect(first).rejects.toMatchObject({
      code: "network",
      message: "the engine's code did not load: integrity mismatch",
    });
    expect(h.state).toEqual({
      kind: "failed",
      reason: "the engine's code did not load: integrity mismatch",
    });
    expect(h.failure).toMatchObject({ code: "network" });
    expect(states.map((s) => s.kind)).toEqual(["failed"]);
    expect(make).not.toHaveBeenCalled();
    await expect(h.call(METHOD.hover, {} as never)).rejects.toThrow(/did not load/);
    const again = h.activate();
    expect(loads).toHaveLength(2);
    loads[1]?.resolve({});
    await again;
    expect(make).toHaveBeenCalledTimes(1);
    expect(h.state.kind).toBe("ready");
  });

  it("is failed when the engine cannot be made from the chunk, and the next start loads it again", async () => {
    const made = stub();
    let fails = true;
    const make = vi.fn(() => {
      if (fails) throw new TypeError("Engine is not a constructor");
      return made as unknown as Engine;
    });
    const h = new EngineHandle({ manifest, base, make });
    h.sync(METHOD.didOpen, opened);
    h.serve(METHOD.items, () => {}, { uri });
    const first = h.activate();
    loads[0]?.resolve({});
    await expect(first).rejects.toMatchObject({
      code: "protocol",
      message: "the engine could not be made: Engine is not a constructor",
    });
    expect(h.state.kind).toBe("failed");
    // What the handle kept stays its own for the next start.
    expect(h.text(uri)).toBe("a()");
    fails = false;
    const again = h.activate();
    expect(loads).toHaveLength(2);
    loads[1]?.resolve({});
    await again;
    expect(made.told.slice(0, 2)).toEqual([
      ["keep", opened, NO_CONTEXT],
      ["serve", "playground/items"],
    ]);
    expect(h.state.kind).toBe("ready");
  });

  it("ends a start whose chunk loads after a close", async () => {
    const { h } = handle();
    const started = h.activate();
    h.close();
    loads[0]?.resolve({});
    await expect(started).rejects.toThrow(/closed/);
  });
});
