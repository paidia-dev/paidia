/**
 * Features on the model core (docs/plan.md D117): a feature installs once, owns keys of the
 * snapshot, follows the code, and reaches the server only through its link; the kernel's
 * closed list keeps a document sync, `initialize` and `produce` out of it.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Channel } from "../../kernel/channel.ts";
import type { EngineState } from "../../kernel/engine.ts";
import type { Manifest } from "../../protocol/index.ts";
import { fakeLanguage, fakeRegistry } from "../kernel-fake.ts";
import type { Feature, FeatureHost, Link } from "./feature.ts";
import { lsp } from "../features/lsp.ts";
import { remote } from "../features/remote.ts";
import { createModel, type Model } from "./model.ts";
import type { MarksKeys } from "./types.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const models: Model[] = [];
afterEach(() => {
  for (const m of models.splice(0)) m.dispose();
});

const manifest = {
  manifest: 1,
  id: "toy",
  name: "Toy",
  version: "1",
  aliases: [],
  extensions: [".toy"],
  grammar: { scopeName: "source.toy", path: "g.json" },
  workers: [{ id: "w", serves: ["run"], variants: [] }],
  outputs: [],
  examples: [],
  license: "MIT",
} as unknown as Manifest;

let rigs = 0;
function modelOf(code = "a"): Model {
  const listeners = new Set<(s: EngineState) => void>();
  const engine = {
    state: { kind: "idle" } as EngineState,
    onState: (h: (s: EngineState) => void) => {
      listeners.add(h);
      return () => listeners.delete(h);
    },
    downloadOf: () => ({ variant: 0, runtime: "wasm", bytes: 1 }),
    remoteWorkers: [],
    remote: undefined,
    channel: {} as Channel,
  };
  const scope = `feature-${++rigs}`;
  fakes.set(
    scope,
    fakeRegistry(async () => fakeLanguage({ manifest, engine })),
  );
  const model = createModel({ language: "toy", code, scope });
  models.push(model);
  return model;
}

const third = (name: string, install: (host: FeatureHost) => unknown): Feature => ({
  name,
  install,
});

describe("a feature on the model core", () => {
  it("installs once, its needs first, and the same API comes back", () => {
    const model = modelOf();
    const order: string[] = [];
    const base = third("acme.base", () => {
      order.push("base");
      return { base: true };
    });
    const top: Feature = {
      name: "acme.top",
      needs: [base],
      install: () => {
        order.push("top");
        return { top: true };
      },
    };
    expect(model.use(top)).toEqual({ top: true });
    expect(model.use(top)).toBe(model.use(top));
    expect(model.use(base)).toEqual({ base: true });
    expect(order).toEqual(["base", "top"]);
    expect(model.hasFeature("acme.top")).toBe(true);
    expect(model.hasFeature("acme.other")).toBe(false);
  });

  it("takes a name with a dot from a third party, and loads nothing without a loader", async () => {
    const model = modelOf();
    expect(() => model.use(third("grader", () => ({})))).toThrow(/a dot/);
    await expect(model.loadFeature("lsp" as never)).rejects.toThrow(/createModel/);
  });

  it("keeps a third party's slice under ext, and the core's keys its own", () => {
    const model = modelOf();
    expect(model.snapshot.ext).toBeUndefined();
    const slice = model.use(
      third("acme.grader", (host) => host.slice({ score: 0 }, () => ({ score: 7 }))),
    ) as { get(): { score: number }; set(next: { score: number }): void };
    expect(model.snapshot.ext?.["acme.grader"]).toEqual({ score: 7 });
    slice.set({ score: 9 });
    expect(slice.get()).toEqual({ score: 9 });
  });

  it("tells a feature the code's changes, and stops when it lets go", async () => {
    const model = modelOf("a");
    const seen: string[] = [];
    let off = () => {};
    model.use(
      third("acme.log", (host) => {
        off = host.onCode((c) => seen.push(`${c.by}:${c.from}:${c.code}`));
        return {};
      }),
    );
    model.loadText("b");
    off();
    model.loadText("c");
    expect(seen).toEqual(["host:model:b"]);
  });

  it("runs a feature's disposers when the model goes", () => {
    const model = modelOf();
    const ran = vi.fn();
    model.use(third("acme.d", (host) => host.onDispose(ran)));
    model.dispose();
    expect(ran).toHaveBeenCalledOnce();
  });

  it("gives a feature the queries it names and refuses what carries or runs the document", async () => {
    const model = modelOf();
    const link = model.use(
      third("acme.q", (host) => {
        // The server's questions, as the kernel lists them.
        expect(() => host.link(["textDocument/hover"], ["$/cancelRequest"])).not.toThrow();
        // `initialize`, a document sync and `produce` are not queries: the kernel refuses them.
        for (const method of [
          "initialize",
          "textDocument/didOpen",
          "textDocument/didChange",
          "textDocument/didClose",
          "playground/produce",
          "playground/action",
        ])
          expect(() => host.link([method as never]), method).toThrow(TypeError);
        expect(() => host.link([], ["textDocument/didOpen" as never])).toThrow(TypeError);
        return host.link(["textDocument/hover"]);
      }),
    ) as Link;
    // A query this feature did not name is refused too.
    await expect(link.request("textDocument/definition")).rejects.toThrow(TypeError);
  });
});

describe("the lsp feature on the model core", () => {
  it("adds its keys once installed, and answers nothing before a server runs", async () => {
    const model = modelOf();
    expect("diagnostics" in model.snapshot).toBe(false);
    const server = model.use(lsp);
    expect(model.snapshot).toMatchObject({ diagnostics: [], capabilities: { hover: false } });
    expect(model.use(lsp)).toBe(server);
    expect(await server.hover(0)).toBeNull();
    expect(await server.complete(0)).toEqual([]);
    expect(await server.format()).toBe(false);
  });
});

describe("the remote feature on the model core", () => {
  it("makes a remote the site does not have an error state, and a plain model has none", async () => {
    const plain = modelOf();
    plain.use(remote);
    expect(plain.snapshot.state.remote).toBeUndefined();
    const model = createModel({
      language: "toy",
      code: "a",
      scope: "feature-remote",
      remote: "wss://x.example/",
    });
    models.push(model);
    model.use(remote);
    expect(model.snapshot.state.error).toMatchObject({ code: "remote-unknown" });
  });
});

describe("the built-in features as exports", () => {
  it("are named by `paidia/core`, one each, and install on a bare model", async () => {
    const all = await import("../index.ts");
    const names = {
      cellsFeature: "cells",
      examplesFeature: "examples",
      lspFeature: "lsp",
      marksFeature: "marks",
      remoteFeature: "remote",
      shareFeature: "share",
      storageFeature: "storage",
    } as const;
    for (const [key, name] of Object.entries(names))
      expect((all as unknown as Record<string, Feature>)[key]?.name).toBe(name);
    const model = modelOf();
    model.use(all.marksFeature).mark([{ from: 0, to: 1 }]);
    expect((model.snapshot as unknown as MarksKeys).marked).toHaveLength(1);
  });
});
