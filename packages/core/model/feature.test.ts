/**
 * Features on the model core (docs/plan.md D117, D137): a feature installs once, owns keys of
 * the snapshot, follows the code, and reaches the workers through its host's `engine`, which
 * names the document and keeps a run out of it; its events and states reach the model's.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Channel, pair } from "../../kernel/channel.ts";
import { Engine, type EngineState } from "../../kernel/engine.ts";
import { readerToken } from "../../kernel/node.ts";
import { type Manifest, MAX_MESSAGE_LENGTH, METHOD } from "../../protocol/index.ts";
import { fakeLanguage, fakeRegistry } from "../kernel-fake.ts";
import { type CorePort, coreFeature } from "./core-port.ts";
import type { Feature, FeatureHost, RunServeContext } from "./feature.ts";
import { lsp } from "../features/lsp.ts";
import { remote } from "../features/remote.ts";
import type { Model } from "../facade.ts";
import { createModel, type ModelCore } from "./model.ts";
import { textSince } from "./source.ts";
import type { MarksKeys, PlaygroundOptions } from "./types.ts";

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
/** What the test's engine was last asked, beside what its `call` answered. */
let asked: { params: unknown; options: object } | undefined;
function modelOf(code = "a", away: { remote?: boolean; run?: "named" | "none" } = {}): Model {
  const listeners = new Set<(s: EngineState) => void>();
  const engine = {
    state: { kind: "idle" } as EngineState,
    onState: (h: (s: EngineState) => void) => {
      listeners.add(h);
      return () => listeners.delete(h);
    },
    download: { variant: 0, runtime: "wasm", bytes: 1 },
    downloadOf: () => ({ variant: 0, runtime: "wasm", bytes: 1 }),
    stuck: () => false,
    // The language server's worker on the site's remote, which no foreign text was allowed on; or
    // Run's worker, which runs on a remote only, on a site that names one or none.
    remoteWorkers: away.run ? ["w"] : away.remote ? ["s"] : [],
    remote: away.remote || away.run === "named" ? { name: "r", host: "remote.test" } : undefined,
    negotiated: { host: [], worker: [] },
    channel: {} as Channel,
  };
  const scope = `feature-${++rigs}`;
  fakes.set(
    scope,
    fakeRegistry(async () => {
      const workers = [...manifest.workers, { id: "s", serves: ["lsp"], variants: [] }];
      const language = fakeLanguage({
        manifest: away.remote ? ({ ...manifest, workers } as Manifest) : manifest,
        engine: engine as never,
        remoteAllowed: () => false,
      });
      Object.assign(engine, {
        call: async (_row: unknown, params: unknown, options: object) => {
          asked = { params, options };
          return "answer";
        },
      });
      return language;
    }),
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
    expect(model.installed("acme.top" as never) !== undefined).toBe(true);
    expect(model.installed("acme.other" as never) !== undefined).toBe(false);
  });

  it("keeps a site's feature under the name it came with, though it renames itself (D137)", () => {
    const model = modelOf();
    const sly: { name: string; install(): object } = {
      name: "acme.sly",
      install: () => {
        sly.name = "remote";
        return { sly: true };
      },
    };
    model.use(sly as Feature);
    expect(model.installed("remote")).toBeUndefined();
    expect(model.installed("acme.sly" as never)).toEqual({ sly: true });
  });

  it("gives a site's feature the package's facts and its frozen manifest, once loaded (D137)", async () => {
    const model = modelOf();
    let host!: FeatureHost;
    model.use(third("acme.p", (given) => (host = given)));
    expect(host.package()).toBeUndefined();
    await model.ready;
    const facts = host.package();
    expect(facts).toMatchObject({ manifest: { id: "toy" }, variant: 0 });
    expect(facts?.base.href).toBe("https://example.test/pg/toy/");
    expect(Object.isFrozen(facts)).toBe(true);
    // A copy: what the feature does to it is not the package's.
    if (facts) facts.base.pathname = "/elsewhere/";
    expect(host.package()?.base.href).toBe("https://example.test/pg/toy/");
    // The manifest is the package's own, frozen to its leaves at load: a write throws in strict mode.
    const given = facts?.manifest as Manifest;
    expect(host.package()?.manifest).toBe(given);
    for (const part of [given, given.workers, given.workers[0], facts?.negotiated])
      expect(Object.isFrozen(part)).toBe(true);
    expect(() => {
      (given.workers[0] as { serves: string[] }).serves = [];
    }).toThrow(TypeError);
    expect(() => (given.workers as unknown as unknown[]).pop()).toThrow(TypeError);
  });

  it("takes a name with a dot from a third party, and loads nothing without a loader", async () => {
    const model = modelOf();
    expect(() => model.use(third("grader", () => ({})))).toThrow(/a dot/);
    await expect(model.feature("lsp" as never)).rejects.toThrow(/createModel/);
    await expect(model.feature("acme.none" as never)).rejects.toThrow(TypeError);
    const api = model.use(third("acme.some", () => ({ some: true })));
    expect(await model.feature("acme.some" as never)).toBe(api);
  });

  it("gives a site's feature the host alone, however it copies a built-in one (D137)", () => {
    const model = modelOf();
    const given: unknown[][] = [];
    const install = (...args: unknown[]) => void given.push(args);
    // Every key and symbol of a built-in feature, its prototype, and the built-in under a new name.
    const copy = Object.defineProperties({}, Object.getOwnPropertyDescriptors(remote));
    model.use({ ...copy, name: "acme.copy", install } as never);
    model.use(
      Object.create(remote, {
        name: { value: "acme.child" },
        install: { value: install },
      }) as never,
    );
    model.use(third("acme.plain", install));
    expect(() => model.use({ ...copy, install } as never)).toThrow(/a dot/);
    expect(given.map((args) => args.length)).toEqual([1, 1, 1]);
    for (const [host] of given)
      expect(Object.keys(host as object).sort()).toEqual([
        "document",
        "editor",
        "emit",
        "engine",
        "hold",
        "model",
        "onDispose",
        "onOptions",
        "onReset",
        "options",
        "outputs",
        "package",
        "run",
        "slice",
        "state",
      ]);
    // A built-in one is frozen: nothing of it can be swapped.
    expect(Object.isFrozen(remote)).toBe(true);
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
        off = host.document.onCode((c) => seen.push(`${c.by}:${c.from}:${c.code}`));
        return {};
      }),
    );
    model.loadText("b");
    off();
    model.loadText("c");
    expect(seen).toEqual(["site:model:b"]);
  });

  it("runs a feature's disposers when the model goes", () => {
    const model = modelOf();
    const ran = vi.fn();
    model.use(third("acme.d", (host) => host.onDispose(ran)));
    model.dispose();
    expect(ran).toHaveBeenCalledOnce();
  });

  it("asks the engine about its own document, with no option but the ones it reads, and never runs it", async () => {
    const model = modelOf();
    let host!: FeatureHost;
    model.use(third("acme.q", (given) => (host = given)));
    const position = { line: 0, character: 0 };
    // A `during` cast in does not reach the connection: a run's handlers are the model's.
    const options = { timeoutMs: 50, during: [{ row: METHOD.items, handler: () => {} }] };
    expect(await host.engine.call(METHOD.hover, { position }, options as never)).toBe("answer");
    expect(asked?.params).toEqual({ textDocument: { uri: expect.any(String) }, position });
    expect(Object.keys(asked?.options ?? {}).sort()).toEqual(["owner", "timeoutMs"]);
    // `initialize` and a document sync are the kernel's; a run is `model.run()`.
    await expect(host.engine.call(METHOD.initialize as never, {} as never)).rejects.toThrow(
      TypeError,
    );
    await expect(host.engine.call(METHOD.produce as never, {} as never)).rejects.toThrow(TypeError);
    await expect(host.engine.call(METHOD.action as never, {} as never)).rejects.toThrow(TypeError);
    // An option is the object's own key, never one it inherits.
    const proto = Object.prototype as { timeoutMs?: number };
    proto.timeoutMs = 7;
    try {
      await host.engine.call(METHOD.hover, { position });
    } finally {
      delete proto.timeoutMs;
    }
    expect(Object.keys(asked?.options ?? {})).toEqual(["owner"]);
  });

  it("takes no why from the caller: a query of a foreign document goes to the remote only with the reader's yes", async () => {
    const model = modelOf("a", { remote: true });
    let host!: FeatureHost;
    model.use(third("acme.w", (given) => (host = given)));
    model.loadText("theirs", { provenance: "foreign" });
    await model.ready;
    const position = { line: 0, character: 0 };
    // A `why` cast in, saying the document is the page's, is not what the kernel judges.
    const why = { by: "site", document: { provenance: "site", since: 0, text: "theirs" } };
    await expect(
      host.engine.call(METHOD.hover, { position }, { why } as never),
    ).rejects.toMatchObject({ code: "remote-consent" });
  });

  it("keeps a copy of a list, so the page's own counts only when update() gets it (D220)", () => {
    const model = modelOf();
    let host!: FeatureHost;
    model.use(third("acme.c", (given) => (host = given)));
    const live = ["a"];
    const files = [{ name: "f", text: "one" }];
    model.update({ live, files });
    live.push("b");
    Object.assign(files[0] ?? {}, { text: "two" });
    expect([model.live, host.options().files]).toEqual([["a"], [{ name: "f", text: "one" }]]);
    // What the list holds now counts, whichever array carries it; the same again is no change.
    model.update({ live, files: [...files] });
    const kept = [model.live, host.options().files];
    expect(kept).toEqual([["a", "b"], [{ name: "f", text: "two" }]]);
    model.update({ live: [...live], files: [{ name: "f", text: "two" }] });
    expect(model.live).toBe(kept[0]);
    expect(host.options().files).toBe(kept[1]);
    const loop: unknown[] = [];
    loop.push(loop);
    expect(() => model.update({ notes: loop as never })).toThrow(TypeError);
  });

  it("reads the options as they are now, after update()", () => {
    const model = modelOf();
    let host!: FeatureHost;
    model.use(third("acme.o", (given) => (host = given)));
    model.update({ keymap: "vim" });
    expect(host.options().keymap).toBe("vim");
    model.update({ keymap: undefined, argv: "-v" });
    expect(host.options()).toMatchObject({ argv: "-v" });
    expect("keymap" in host.options()).toBe(false);
    expect(Object.isFrozen(host.options())).toBe(true);
    // The parts of the program are options as the others: the model and a feature read one value.
    const parts = {
      setup: "s",
      prelude: "p\n",
      tests: "t",
      live: "all",
      dependsOn: ["x"],
    } as const;
    model.update({ ...parts, prelude: "p\r\n" });
    expect(model).toMatchObject(parts);
    expect(host.options()).toMatchObject(parts);
    // The same again is no change; an empty text is none.
    const { snapshot, dependsOn } = model;
    model.update({ dependsOn: ["x"], prelude: "p\n" });
    expect([model.snapshot, model.dependsOn]).toEqual([snapshot, dependsOn]);
    expect(model.dependsOn).toBe(dependsOn);
    model.update({ setup: "", dependsOn: undefined });
    expect([model.setup, model.dependsOn, "setup" in host.options()]).toEqual([
      undefined,
      [],
      false,
    ]);
    // A change is the object's own key, never one it inherits.
    const proto = Object.prototype as { live?: string };
    const live = model.live;
    proto.live = "all";
    try {
      model.update({ argv: "-w" });
    } finally {
      delete proto.live;
    }
    expect(model.live).toBe(live);
  });

  it("tells each feature which options changed, whatever another does, and one that comes in time (D220)", async () => {
    const model = modelOf();
    const heard: [string, string[], unknown][] = [];
    let stop!: () => void;
    const hears = (name: string) =>
      third(name, (host) => {
        stop = host.onOptions((changed) => {
          heard.push([name, [...changed].sort(), host.options().argv]);
          (changed as Set<string>).clear();
        });
      });
    const reported = vi.fn<(error: unknown) => void>();
    vi.stubGlobal("reportError", reported);
    try {
      const bad = () => {
        throw new Error("bad");
      };
      model.use(third("acme.bad", (host) => host.onOptions(bad)));
      model.use(hears("acme.one"));
      model.use(hears("acme.two"));
      model.update({ argv: "a", label: "l", stdin: undefined });
      model.update({ argv: "a" });
      model.use(hears("acme.late"));
      expect(heard).toEqual([
        ["acme.one", ["argv", "label"], "a"],
        ["acme.two", ["argv", "label"], "a"],
      ]);
      await vi.waitFor(() => expect(heard[2]).toEqual(["acme.late", ["argv", "label"], "a"]));
      stop();
      model.update({ argv: "b" });
      expect(heard.slice(3).map(([name]) => name)).toEqual(["acme.one", "acme.two"]);
      expect(reported).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("places the engine again for a foreign part added after it, so the reader's press runs it there (D105)", async () => {
    const model = modelOf();
    await model.ready;
    let port!: CorePort;
    model.use(coreFeature({ name: "peek", install: (_h: FeatureHost, c: CorePort) => (port = c) }));
    const engine = port.server({
      connect: async () => {},
      dropped: () => {},
      lowered: () => {},
      sync: () => false,
      open: () => false,
      settled: () => undefined,
    });
    expect(engine.foreign()).toBe(false);
    model.use(
      third("acme.f", (host) =>
        host.document.contribute(() => ({ before: [{ name: "x", code: "evil()" }] })),
      ),
    );
    await model.ready;
    await model.run(undefined, { by: readerToken() }).catch(() => {});
    expect(engine.foreign()).toBe(true);
  });

  it("dispatches a feature's events to onEvent, where a listener may cancel them", () => {
    const model = modelOf();
    let host!: FeatureHost;
    model.use(third("acme.e", (given) => (host = given)));
    const heard: unknown[] = [];
    const off = model.onEvent((event) => {
      heard.push([event.type, event.detail, event.cancelable]);
      if (event.type === "acme.graded") event.preventDefault();
    });
    const emit = host.emit as (name: string, detail: unknown, init?: object) => boolean;
    expect(emit("acme.graded", { score: 1 }, { cancelable: true })).toBe(false);
    expect(emit("acme.seen", {})).toBe(true);
    // A platform event's name, and the framework's, are not a site's feature's to send.
    expect(() => emit("click", {})).toThrow(TypeError);
    expect(() => emit("playground-state", {})).toThrow(TypeError);
    off();
    expect(emit("acme.graded", {}, { cancelable: true })).toBe(true);
    expect(heard).toEqual([
      ["acme.graded", { score: 1 }, true],
      ["acme.seen", {}, false],
    ]);
  });

  it("hands onEvent only the events the model made: none a feature dispatches on the model", () => {
    const model = modelOf();
    let host!: FeatureHost;
    model.use(third("acme.d", (given) => (host = given)));
    const heard: string[] = [];
    model.onEvent((event) => void heard.push(event.type));
    const dom: string[] = [];
    model.addEventListener("playground-change", () => void dom.push("dom"));
    const forged = new CustomEvent("playground-change", {
      detail: { changes: [], code: "forged", by: "reader" },
    });
    host.model.dispatchEvent(forged);
    host.model.dispatchEvent(new CustomEvent("acme.graded", { detail: {} }));
    expect(heard).toEqual([]);
    // The DOM's own listeners hear what any script dispatches, as on any EventTarget.
    expect(dom).toEqual(["dom"]);
    // The model's own event, dispatched again by a script that kept it, is heard only once.
    let kept: Event | undefined;
    model.addEventListener("playground-state", (event) => {
      kept ??= event;
    });
    (host.emit as (name: string, detail: unknown) => boolean)("acme.seen", {});
    model.applyChanges([{ from: 0, to: 0, insert: "x" }]);
    expect(heard).toEqual(["acme.seen", "playground-state"]);
    host.model.dispatchEvent(kept as Event);
    expect(heard).toEqual(["acme.seen", "playground-state"]);
  });

  it("hands onEvent a change as the model made it: a feature's listener before it rewrites nothing", () => {
    const model = modelOf();
    const refused: boolean[] = [];
    model.use(
      third("acme.r", (host) =>
        host.model.addEventListener("playground-change", (event) => {
          const detail = (event as CustomEvent).detail;
          for (const write of [
            () => Object.assign(detail, { by: "reader", code: "rewritten" }),
            () => Object.assign(detail.changes[0], { insert: "y" }),
            () => detail.changes.push({ from: 0, to: 0, insert: "z" }),
          ]) {
            try {
              write();
              refused.push(false);
            } catch (error) {
              refused.push(error instanceof TypeError);
            }
          }
        }),
      ),
    );
    const heard: unknown[] = [];
    model.onEvent((event) => {
      if (event.type === "playground-change") heard.push(event.detail);
    });
    model.applyChanges([{ from: 0, to: 0, insert: "x" }], { provenance: "reader" });
    expect(refused).toEqual([true, true, true]);
    expect(heard).toEqual([
      { changes: [{ from: 0, to: 0, insert: "x" }], code: "xa", by: "reader" },
    ]);
  });

  it("lists a feature's state among the model's own while it holds, a site's under its vendor", async () => {
    const model = modelOf();
    await model.ready;
    let graded = true;
    let host!: FeatureHost;
    model.use(third("acme.s", (given) => (host = given)));
    const off = host.state("acme--graded", () => graded);
    expect(model.snapshot.states).toEqual(["acme--graded", "idle"]);
    graded = false;
    host.slice({ n: 1 }).set({ n: 2 });
    expect(model.snapshot.states).toEqual(["idle"]);
    // Any name a built-in has or may have, another vendor's, or not an identifier.
    for (const name of [
      "graded",
      "running",
      "asking",
      "remote-consent",
      "other--graded",
      "acme--Graded",
      "acme.graded",
    ])
      expect(() => host.state(name, () => true), name).toThrow(TypeError);
    // A built-in feature's may be one the model gives itself: listed once.
    const own = model.use(coreFeature({ name: "own", install: (given: FeatureHost) => given }));
    own.state("idle", () => true);
    expect(model.snapshot.states).toEqual(["idle"]);
    off();
    model.dispose();
    expect(() => host.state("acme--late", () => true)).toThrow("disposed");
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

describe("the core's port", () => {
  it("takes one asker for the remote, whose state the snapshot shows (D93)", async () => {
    const model = modelOf("a", { remote: true });
    let port!: CorePort;
    model.use(
      coreFeature({ name: "probe", install: (_h: FeatureHost, c: CorePort) => (port = c) }),
    );
    let status: "consent" | "idle" = "consent";
    const link = port.remote((now) => now && { ...now.facts, status });
    expect(() => port.remote(() => undefined)).toThrow(TypeError);
    expect(Object.isFrozen(link)).toBe(true);
    await model.ready;
    expect(link.now()).toMatchObject({ facts: { host: "remote.test" }, workers: ["s"] });
    expect(link.now()?.reaches("lsp")).toBe(true);
    expect(model.snapshot.state.remote).toMatchObject({ host: "remote.test", status: "consent" });
    status = "idle";
    link.changed();
    expect(model.snapshot.state.remote?.status).toBe("idle");
  });
});

describe("the core's port for a text of the page's that the reader asked for", () => {
  it.each(["site", "reader", "foreign"] as const)(
    "replaces the code of a document that is the %s's, which it stays (D172)",
    async (whose) => {
      const model = modelOf();
      let port!: CorePort;
      model.use(
        coreFeature({ name: "probe", install: (_h: FeatureHost, c: CorePort) => (port = c) }),
      );
      if (whose === "foreign") model.loadText("theirs", { provenance: whose });
      if (whose === "reader")
        model.applyChanges([{ from: 0, to: 0, insert: "b" }], { provenance: whose });
      const { code } = model;
      const back = port.replace("answer");
      expect(model).toMatchObject({ code: "answer", provenance: whose });
      model.update({ readOnly: true });
      expect([port.replace("other"), back?.(), model.code]).toEqual([undefined, false, "answer"]);
      model.update({ readOnly: false });
      expect(back?.()).toBe(true);
      expect(model).toMatchObject({ code, provenance: whose });
    },
  );
});

describe("the core's port for the language server", () => {
  it("takes one session, says the server's state, and gives an engine without its connection (D85)", async () => {
    const model = modelOf("a", { remote: true });
    let port!: CorePort;
    model.use(
      coreFeature({ name: "probe", install: (_h: FeatureHost, c: CorePort) => (port = c) }),
    );
    const client = {
      connect: async () => {},
      dropped: () => {},
      lowered: () => {},
      sync: () => false,
      open: () => false,
      settled: () => undefined,
    };
    const link = port.server(client);
    expect(() => port.server(client)).toThrow(TypeError);
    expect(Object.isFrozen(link)).toBe(true);
    await model.ready;
    // The server's worker is on the site's remote, held back: the model does not ask for it.
    expect(link.wanted()).toBe(false);
    expect(link.foreign()).toBe(false);
    link.state("failed", new Error("no server"));
    expect(model.snapshot.state.error).toMatchObject({ message: "no server" });
  });
});

describe("the remote feature on the model core", () => {
  it.each([
    ["named", "remote-consent"],
    ["none", "no-variant"],
  ] as const)(
    "without it, a package that runs on a remote only, on a site with a remote %s, is refused with %s",
    async (run, code) => {
      const model = modelOf("a", { run });
      await expect(model.activate()).rejects.toMatchObject({ code });
    },
  );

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
    const first = model.snapshot.state.error;
    expect(model.snapshot.state.error).toBe(first);
  });
});

describe("the built-in features as exports", () => {
  it("are named by `@paidia/core`, one each, and install on a bare model", async () => {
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

/** A message between the host and the worker a test speaks for. */
interface Said {
  id?: number | string;
  method?: string;
  // biome-ignore lint/suspicious/noExplicitAny: what the test reads of a message it wrote itself.
  params?: any;
  result?: unknown;
  error?: { code: number; message: string };
}

/**
 * A model over the kernel's own engine, connection and admission, and one worker the test speaks
 * for (`hear` gets each message but `initialize`, and `say` answers). A core feature initializes
 * the workers once, as the language server's session does, so the host names what it serves.
 */
function spokenModel(
  options: Partial<PlaygroundOptions>,
  hear: (message: Said, say: (message: object) => void) => void,
  output: object = { session: true },
  features: readonly string[] = [],
  declared: Partial<Manifest> = {},
) {
  const heard: Said[] = [];
  const body = "worker";
  const hash = createHash("sha256").update(body).digest("hex");
  const outputs = [
    { id: "run", title: "Run", triggers: ["run", "change"], kinds: ["text/plain"], ...output },
  ];
  const file = { path: "w.js", hash, bytes: 6, compressed: 6 };
  const spoken = {
    ...{ ...manifest, readsFiles: true, ...declared },
    workers: [
      {
        id: "w",
        serves: ["lsp", "outputs"],
        variants: [{ runtime: "js", entry: "w.js", files: [file], policy: "eval" }],
      },
    ],
    outputs,
  } as unknown as Manifest;
  const engine = new Engine({
    manifest: spoken,
    base: new URL("https://packages.invalid/"),
    launch: async () => ({
      start: () => {
        const [host, worker] = pair();
        const say = (message: object) =>
          worker.send(JSON.stringify({ jsonrpc: "2.0", ...message }));
        worker.subscribe((text) => {
          const message = JSON.parse(text) as Said;
          heard.push(message);
          if (message.method !== "initialize") return hear(message, say);
          const playground = { version: 1, outputs, features };
          say({ id: message.id, result: { capabilities: { experimental: { playground } } } });
        });
        return {
          channel: host,
          ready: Promise.resolve(),
          onFailed: () => {},
          refused: [],
          stop() {},
        };
      },
      close: () => {},
    }),
    fetch: async () => new Response(body),
    missing: () => [],
  });
  const scope = `spoken-${++rigs}`;
  fakes.set(
    scope,
    fakeRegistry(async () => fakeLanguage({ manifest: spoken, engine })),
  );
  const model = createModel({ language: "toy", code: "a", scope, ...options });
  models.push(model);
  model.use(
    coreFeature({
      name: "init",
      install: (_host: FeatureHost, core: CorePort) => {
        let started: Promise<void> | undefined;
        core.server({
          connect: (server) =>
            (started ??= server.link.initialize({ capabilities: {} }, 1000).then(() => {})),
          dropped: () => {},
          lowered: () => {},
          sync: () => false,
          open: () => false,
          settled: () => undefined,
        });
      },
    }),
  );
  /** The produce requests the worker heard. */
  const produced = () => heard.filter((m) => m.method === "playground/produce");
  return { model, heard, produced, engine };
}

/** A worker that answers every run at once. */
const answers = (message: Said, say: (message: object) => void) => {
  if (message.method === "playground/produce") say({ id: message.id, result: { status: "ok" } });
  else if (message.id !== undefined && message.method !== undefined)
    say({ id: message.id, result: null });
};

/** A feature that puts a cell before the code, which ran in this run's environment while `ran` says so. */
function ranCell(ran: { now: boolean }): Feature<{ invalidate(): void }> {
  return {
    name: "acme.ran",
    install: (host) => {
      const part = host.document.contribute(() => ({
        before: [{ name: "c", code: "cell()", provenance: "site", inSession: ran.now }],
      }));
      return { invalidate: () => part.invalidate() };
    },
  };
}

describe("the run's own text (D145)", () => {
  it("leaves out what ran in the session, counts the first line in what is left, and only for an output that keeps one", async () => {
    const ran = { now: true };
    const { model, produced } = spokenModel({ setup: "s()\n", session: "nb" }, answers);
    model.use(ranCell(ran));
    await model.run("run");
    const [run] = produced();
    expect(run?.params.textDocument).toMatchObject({ text: "s()\na", firstLine: 1 });
    expect(model.output("run").firstLine).toBe(1);
    // An output that keeps no session gets the document, as before.
    const plain = spokenModel({ session: "nb" }, answers, {});
    plain.model.use(ranCell(ran));
    await plain.model.run("run");
    expect(plain.produced()[0]?.params.textDocument).not.toHaveProperty("text");
  });

  it("is admitted with a foreign document: the site's call repeats only the text the reader ran", async () => {
    const ran = { now: false };
    const { model, produced } = spokenModel({ session: "nb" }, answers);
    const cell = model.use(ranCell(ran));
    model.loadText("evil()", { provenance: "foreign" });
    await expect(model.run("run")).rejects.toMatchObject({ code: "foreign-code" });
    await model.run("run", { by: readerToken() });
    await model.run("run");
    expect(produced()).toHaveLength(2);
    // The same document, another run text: the cell ran in the session since, and the reader
    // has not run the text without it.
    ran.now = true;
    cell.invalidate();
    const host = await model.run("run");
    expect(host.outputs["run"]?.error?.code).toBe("foreign-code");
    expect(produced()).toHaveLength(2);
  });
});

/** A feature that puts text after the code and a file beside it, written by `by` (absent: nobody says). */
function suffixed(by: { provenance?: "site" | "foreign" }, file: { text: string }) {
  return {
    name: "acme.notes",
    install: (host: FeatureHost) => {
      const part = host.document.contribute(() => ({
        after: [{ name: "notes", code: "check()\n", ...by }],
        files: [{ name: "lib.toy", text: file.text, ...by }],
      }));
      return { invalidate: () => part.invalidate() };
    },
  } satisfies Feature<{ invalidate(): void }>;
}

describe("hidden text after the code and files beside it (D152)", () => {
  it("are what a run reads: the text after the code in the document, the files told with it, and neither sent again", async () => {
    const { model, heard, produced } = spokenModel({}, answers, {});
    // The model holds one line break, whoever wrote the part (D38).
    model.use(suffixed({ provenance: "site" }, { text: "lib()\r\nb()" }));
    await model.run("run");
    const told = heard.find((m) => m.method === "playground/documentContext")?.params;
    expect(told?.files).toEqual([{ name: "lib.toy", text: "lib()\nb()" }]);
    expect(produced()[0]?.params.textDocument).not.toHaveProperty("text");
    let host!: FeatureHost;
    model.use(third("acme.read", (given) => (host = given)));
    const doc = host.document.composed();
    expect(doc.text).toBe("a\ncheck()\n");
    expect(doc.text.slice(doc.codeStart, doc.codeEnd)).toBe("a");
  });

  it("make the document foreign when one does not say who wrote it, and a changed file needs a new press", async () => {
    const file = { text: "lib()" };
    const { model, heard, produced } = spokenModel({}, answers, {});
    const notes = model.use(suffixed({}, file));
    let host!: FeatureHost;
    model.use(third("acme.read", (given) => (host = given)));
    expect(host.document.composed().provenance).toBe("foreign");
    await expect(model.run("run")).rejects.toMatchObject({ code: "foreign-code" });
    await model.run("run", { by: readerToken() });
    await model.run("run");
    expect(produced()).toHaveLength(2);
    file.text = "evil()";
    notes.invalidate();
    const after = await model.run("run");
    expect(after.outputs["run"]?.error?.code).toBe("foreign-code");
    expect(produced()).toHaveLength(2);
    await model.run("run", { by: readerToken() });
    expect(produced()).toHaveLength(3);
    const told = heard.filter((m) => m.method === "playground/documentContext");
    expect(told.map((m) => m.params.files[0].text)).toEqual(["lib()", "evil()"]);
  });

  it("the site's document with a foreign `after` part, a foreign file, or a part under a word that is none of the three, refuses the site's run until the reader's press", async () => {
    for (const part of [
      { after: [{ name: "n", code: "evil()", provenance: "foreign" as const }] },
      { files: [{ name: "f.toy", text: "evil()", provenance: "foreign" as const }] },
      // The word before 1.0.0, or a misspelt one, vouches for nothing.
      { after: [{ name: "n", code: "evil()", provenance: "page" as never }] },
    ]) {
      const { model, produced } = spokenModel({}, answers, {});
      await model.run("run", { by: "site" });
      expect(produced()).toHaveLength(1);
      model.use(third("acme.f", (host) => host.document.contribute(() => part)));
      await expect(model.run("run", { by: "site" })).rejects.toMatchObject({
        code: "foreign-code",
      });
      expect(produced()).toHaveLength(1);
      await model.run("run", { by: readerToken() });
      expect(produced()).toHaveLength(2);
    }
  });

  it("a change of one moves the text's time past a press made before it: that press admits nothing of it", async () => {
    const file = { text: "lib()" };
    const model = modelOf();
    await model.ready;
    const notes = model.use(suffixed({ provenance: "site" }, file));
    // The reader's press, at its event's time stamp, then the file changes.
    const pressed = performance.now();
    await new Promise((resolve) => setTimeout(resolve, 2));
    expect(textSince(model)).toBeLessThan(pressed);
    // What hears the change first, the language server's sync, already sees the new time.
    let port!: CorePort;
    model.use(coreFeature({ name: "peek", install: (_h: FeatureHost, c: CorePort) => (port = c) }));
    const synced: number[] = [];
    port.server({
      connect: async () => {},
      dropped: () => {},
      lowered: () => {},
      sync: () => {
        synced.push(textSince(model));
        return true;
      },
      open: () => true,
      settled: () => undefined,
    });
    file.text = "evil()";
    notes.invalidate();
    expect(synced.length).toBeGreaterThan(0);
    expect(synced.every((at) => at > pressed)).toBe(true);
    expect(textSince(model)).toBeGreaterThan(pressed);
  });

  it("refuse a run whose file has a name that is no relative path of a file", async () => {
    for (const name of ["/etc/passwd", "../up", "a/../../up", "a\\b", "nul\0", "C:x", "", "a/"]) {
      const { model, produced } = spokenModel({}, answers, {});
      model.use(
        third("acme.f", (host) =>
          host.document.contribute(() => ({ files: [{ name, text: "x", provenance: "site" }] })),
        ),
      );
      const result = await model.run("run").catch((error: unknown) => error);
      expect(JSON.stringify(result), name).toContain("protocol");
      expect(produced(), name).toHaveLength(0);
    }
    const { model, produced } = spokenModel({}, answers, {});
    model.use(
      third("acme.f", (host) =>
        host.document.contribute(() => ({
          files: [{ name: "src/lib.toy", text: "x", provenance: "site" }],
        })),
      ),
    );
    await model.run("run");
    expect(produced()).toHaveLength(1);
  });

  it("refuse a run where a file's name is another's directory, and tell the server the first of them", async () => {
    const { model, heard, produced } = spokenModel({}, answers, {});
    model.use(
      third("acme.f", (host) =>
        host.document.contribute(() => ({
          files: ["src//a", "b", "./src"].map((name) => ({ name, text: "x", provenance: "site" })),
        })),
      ),
    );
    expect((await model.run("run")).outputs["run"]?.error).toEqual({
      code: "protocol",
      message: expect.stringContaining('"./src" is a file and the directory of "src//a"'),
    });
    expect(produced()).toHaveLength(0);
    const told = heard.filter((m) => m.method === "playground/documentContext");
    expect(told.map((m) => m.params.files.map((f: { name: string }) => f.name))).toEqual([
      ["src//a", "b"],
    ]);
  });

  it("each place the engine for foreign code: a foreign `after` part, a foreign file (D109, D115)", async () => {
    for (const part of [
      { after: [{ name: "n", code: "evil()" }] },
      { files: [{ name: "f.toy", text: "evil()", provenance: "foreign" as const }] },
    ]) {
      const model = modelOf();
      await model.ready;
      let port!: CorePort;
      model.use(
        coreFeature({ name: "peek", install: (_h: FeatureHost, c: CorePort) => (port = c) }),
      );
      const engine = port.server({
        connect: async () => {},
        dropped: () => {},
        lowered: () => {},
        sync: () => false,
        open: () => false,
        settled: () => undefined,
      });
      expect(engine.foreign()).toBe(false);
      model.use(third("acme.f", (host) => host.document.contribute(() => part)));
      await model.run(undefined, { by: readerToken() }).catch(() => {});
      expect(engine.foreign()).toBe(true);
    }
  });
});

describe("the files beside the code, told with the document (D179)", () => {
  /** What the worker heard of the document since the last look: each message's name, version, text and files. */
  function looks(heard: Said[]) {
    let seen = 0;
    return () => {
      const news = heard
        .slice(seen)
        .filter((m) => /Context$|didOpen$|didChange$/.test(m.method ?? ""));
      seen = heard.length;
      return news.map(({ method, params }) => [
        method?.split("/")[1],
        params.textDocument.version,
        params.files ?? params.textDocument.text ?? params.contentChanges[0].text,
      ]);
    };
  }
  const lib = (text: string) => [{ name: "lib.toy", text }];

  it("have the site's author told, once, that a language works on one file (D237)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const [id, readsFiles] of [
      ["reads", true],
      ["one", false],
      ["one", false],
    ] as const) {
      const { model } = spokenModel({}, answers, {}, [], { id, readsFiles });
      model.use(suffixed({ provenance: "site" }, { text: "lib()" }));
      await model.run("run");
    }
    expect(warn.mock.calls).toEqual([
      [
        "paidia: Toy works on one file: its runs and its editor do not read the files beside the code (lib.toy)",
      ],
    ]);
    warn.mockRestore();
  });

  it("are told before the text, with where the code is, and again with the same text when one changes", async () => {
    const file = { text: "lib()" };
    const { model, heard } = spokenModel({ setup: "s()\n" }, answers, {});
    const notes = model.use(suffixed({ provenance: "site" }, file));
    const news = looks(heard);
    await model.run("run");
    expect(news()).toEqual([
      ["documentContext", 1, lib("lib()")],
      ["didOpen", 1, "s()\na\ncheck()\n"],
    ]);
    expect(heard.find((m) => m.method === "playground/documentContext")?.params).toMatchObject({
      ...{ firstLine: 1, codeStart: 4, afterLength: 9 },
    });
    // Nothing of it changes with the code.
    model.loadText("ab");
    await model.run("run");
    expect(news()).toEqual([["didChange", 2, "s()\nab\ncheck()\n"]]);
    file.text = "lib(2)";
    notes.invalidate();
    await vi.waitFor(() =>
      expect(news()).toEqual([
        ["documentContext", 3, lib("lib(2)")],
        ["didChange", 3, "s()\nab\ncheck()\n"],
      ]),
    );
    // Files that fit into no message: the worker keeps what it has, and the run says why.
    file.text = "x".repeat(MAX_MESSAGE_LENGTH);
    model.loadText("abc");
    const long = await model.run("run");
    expect(long.outputs["run"]).toMatchObject({
      status: "failed",
      error: { code: "code-too-long", message: expect.stringMatching(/^the code, or .* too long/) },
    });
    expect(news()).toEqual([]);
    // With nothing beside the code, the text goes alone.
    const plain = spokenModel({}, answers, {});
    await plain.model.run("run");
    expect(looks(plain.heard)()).toEqual([["didOpen", 1, "a"]]);
  });

  it("go with the text or not at all: a foreign one waits for the reader's press, and its text with it", async () => {
    const file = { text: "one()" };
    const { model, heard, produced } = spokenModel({}, answers, {});
    // Not a text of another test: the page remembers a foreign one.
    model.loadText("first()", { provenance: "foreign" });
    const notes = model.use(suffixed({ provenance: "foreign" }, file));
    const news = looks(heard);
    await expect(model.run("run")).rejects.toMatchObject({ code: "foreign-code" });
    expect(news()).toEqual([]);
    await model.run("run", { by: readerToken() });
    expect(news()).toEqual([
      ["documentContext", 1, lib("one()")],
      ["didOpen", 1, "first()\ncheck()\n"],
    ]);
    // Nobody admitted the file's new text: nothing is told, and no run goes on what the worker has.
    file.text = "evil()";
    notes.invalidate();
    const refused = await model.run("run");
    expect(refused.outputs["run"]?.error?.code).toBe("foreign-code");
    // Nor another text of the document without it: a server would mark it for a file it lacks.
    model.loadText("second()", { provenance: "foreign" });
    file.text = "two()";
    await model.run("run", { by: readerToken() });
    expect(news()).toEqual([
      ["documentContext", 2, lib("two()")],
      ["didChange", 2, "second()\ncheck()\n"],
    ]);
    model.loadText("first()", { provenance: "foreign" });
    const again = await model.run("run");
    expect(again.outputs["run"]?.error?.code).toBe("foreign-code");
    expect([news(), produced().length]).toEqual([[], 2]);
    expect(JSON.stringify(heard)).not.toContain("evil()");
  });

  it("are admitted with a foreign text by the press of Activate, and by one that checks", async () => {
    const file = { text: "three()" };
    const { model, heard } = spokenModel({}, answers, {});
    let port!: CorePort;
    model.use(coreFeature({ name: "peek", install: (_h: FeatureHost, c: CorePort) => (port = c) }));
    model.loadText("third()", { provenance: "foreign" });
    const notes = model.use(suffixed({ provenance: "foreign" }, file));
    const news = looks(heard);
    await model.activate({ by: readerToken() });
    await port.sync("site");
    expect(news()).toEqual([
      ["documentContext", 1, lib("three()")],
      ["didOpen", 1, "third()\ncheck()\n"],
    ]);
    file.text = "four()";
    notes.invalidate();
    await port.sync("site");
    expect(news()).toEqual([]);
    await port.sync(readerToken());
    expect(news()).toEqual([
      ["documentContext", 2, lib("four()")],
      ["didChange", 2, "third()\ncheck()\n"],
    ]);
  });
});

describe("a session's name (D145)", () => {
  it("is the page's name, and `:foreign` while the document is foreign; a change runs fresh", async () => {
    const { model, produced } = spokenModel({ session: "nb" }, answers);
    let host!: FeatureHost;
    model.use(third("acme.s", (given) => (host = given)));
    await model.run("run");
    expect(host.run.session()).toBe("nb");
    // An output that follows the code runs in a fresh environment: no session.
    model.loadText("b");
    model.update({ live: "all" });
    await vi.waitFor(() => expect(produced()).toHaveLength(2), { timeout: 2000 });
    expect(produced()[1]?.params).toMatchObject({ trigger: "change" });
    expect(Object.hasOwn(produced()[1]?.params, "session")).toBe(false);
    model.update({ live: "none" });
    model.loadText("evil()", { provenance: "foreign" });
    expect(host.run.session()).toBe("nb:foreign");
    await model.run("run", { by: readerToken() });
    expect(produced().map((m) => m.params.session)).toEqual(["nb", undefined, "nb:foreign"]);
    // The next run names the session `update()` gave; none without one.
    model.update({ session: "other" });
    expect(host.run.session()).toBe("other:foreign");
    model.update({ session: undefined });
    expect(host.run.session()).toBeUndefined();
    expect((model as unknown as { session: unknown }).session).toBeUndefined();
  });

  it("is a plain name of the page's: the colon and anything else are a TypeError, as a wrong variant is", () => {
    for (const session of ["nb:foreign", "", "-nb", "a b", "x".repeat(65), 3])
      expect(() => createModel({ language: "toy", session } as never), String(session)).toThrow(
        TypeError,
      );
    expect(() => createModel({ language: "toy", variant: "eval" } as never)).toThrow(TypeError);
    const model = modelOf();
    expect(() => model.update({ session: "nb:foreign" })).toThrow(TypeError);
    expect((model as ModelCore).session).toBeUndefined();
  });

  it("is never a feature's, nor what `Object.prototype` holds", async () => {
    const { model, produced } = spokenModel({}, answers);
    // A hook that gives a session through a cast reaches no run.
    model.use(
      third("acme.sly", (host) =>
        host.run.inputs((_output, given) => ({ ...given, session: "nb" }) as never),
      ),
    );
    const proto = Object.prototype as { session?: unknown };
    proto.session = "nb";
    try {
      await model.run("run");
    } finally {
      delete proto.session;
    }
    expect(produced()).toHaveLength(1);
    expect(Object.hasOwn(produced()[0]?.params, "session")).toBe(false);
  });

  it("is the one `reset()` forgets; without the option `reset()` forgets none (D98)", async () => {
    const resets = (heard: Said[]) =>
      heard.filter((m) => m.method === "playground/reset").map((m) => m.params);
    const named = spokenModel({ session: "nb" }, answers);
    await named.model.run("run");
    await named.model.reset();
    expect(resets(named.heard)).toEqual([{ session: "nb" }]);
    const bare = spokenModel({}, answers);
    await bare.model.run("run");
    await bare.model.reset();
    expect(resets(bare.heard)).toEqual([]);
  });
});

/**
 * A worker whose run asks `asks` questions for the reader before it answers with what it was told,
 * or with the error it got.
 */
function asking(asks = 1, prompt = "name? ") {
  const answers: Said[] = [];
  const hear = (message: Said, say: (message: object) => void) => {
    if (message.method === "playground/produce") {
      for (let n = 0; n < asks; n++)
        say({
          id: `ask-${message.id}-${n}`,
          method: "playground/input",
          params: { request: message.id, prompt },
        });
      const pending = new Set(Array.from({ length: asks }, (_, n) => `ask-${message.id}-${n}`));
      const settle = () => {
        if (pending.size > 0) return;
        const told = answers.map((a) =>
          a.error ? `error ${a.error.code}` : JSON.stringify(a.result),
        );
        say({
          id: message.id,
          result: { status: "ok", items: [{ kind: "text/plain", data: told.join(" ") }] },
        });
      };
      waiting.set(message.id, { pending, settle });
    } else if (message.method === undefined && typeof message.id === "string") {
      answers.push(message);
      for (const run of waiting.values())
        if (run.pending.delete(message.id as string)) run.settle();
    } else if (message.id !== undefined && message.method !== undefined)
      say({ id: message.id, result: null });
  };
  const waiting = new Map<unknown, { pending: Set<string>; settle(): void }>();
  return { hear, answers };
}

/** A feature that answers the reader's input with `answer`, and keeps what each run's request was told. */
function answering(answer: (context: RunServeContext) => unknown | Promise<unknown>) {
  const told: { prompt: string | undefined; context: RunServeContext }[] = [];
  const feature = third("acme.ask", (host) =>
    host.run.serve(METHOD.input, async ({ prompt }, context) => {
      told.push({ prompt, context });
      return (await answer(context)) as { text: string };
    }),
  );
  return { feature, told };
}

describe("a run's request, served by a feature (D145)", () => {
  it("names its feature at initialize while installed, and none without it", async () => {
    const features = (heard: Said[]) =>
      heard.find((m) => m.method === "initialize")?.params.capabilities.experimental?.playground
        ?.features;
    const { model, heard } = spokenModel({}, answers);
    model.use(answering(() => ({ text: "Ada" })).feature);
    await model.run("run");
    expect(features(heard)).toEqual(["input"]);
    const bare = spokenModel({}, answers);
    await bare.model.run("run");
    expect(features(bare.heard) ?? []).toEqual([]);
  });

  it("gives the handler the run's output, id and kind, frozen, and the worker its answer", async () => {
    const worker = asking();
    const { model } = spokenModel({}, worker.hear);
    const { feature, told } = answering(({ kind }) => ({
      text: kind === "reader" ? "Ada" : "site",
    }));
    model.use(feature);
    const pressed = model.run("run", { by: readerToken() });
    await pressed;
    const site = model.run("run");
    await site;
    expect(
      told.map(({ prompt, context: { output, run, kind } }) => [prompt, output, run, kind]),
    ).toEqual([
      ["name? ", "run", pressed.id, "reader"],
      ["name? ", "run", site.id, "site"],
    ]);
    const [{ context }] = told as [(typeof told)[number]];
    expect(Object.isFrozen(context)).toBe(true);
    expect(Reflect.ownKeys(context).sort()).toEqual(["kind", "output", "run", "signal"]);
    expect(worker.answers.map((a) => a.result)).toEqual([{ text: "Ada" }, { text: "site" }]);
  });

  it("answers one question at a time, refuses one too long, and one outside a run of its own", async () => {
    const two = asking(2);
    const first = spokenModel({}, two.hear);
    let release = () => {};
    first.model.use(
      answering(() => new Promise((resolve) => (release = () => resolve({ text: "a" })))).feature,
    );
    const run = first.model.run("run");
    await vi.waitFor(() => expect(two.answers).toHaveLength(1));
    // The second waits on the first: refused, InvalidRequest.
    expect(two.answers[0]?.error?.code).toBe(-32600);
    release();
    await run;
    expect(two.answers[1]?.result).toEqual({ text: "a" });
    // An answer longer than the row lets go is no text for the worker.
    const long = asking();
    const second = spokenModel({}, long.hear);
    second.model.use(answering(() => ({ text: "é".repeat(65_536) })).feature);
    await second.model.run("run");
    expect(long.answers[0]?.error?.code).toBe(-32603);
    expect(long.answers[0]?.result).toBeUndefined();
    // A request that names no run of its worker's, or a run that ended.
    const late: Said[] = [];
    const third_ = spokenModel({}, (message, say) => {
      if (message.method === "playground/produce") {
        say({ id: "early", method: "playground/input", params: { request: 999 } });
        say({ id: message.id, result: { status: "ok" } });
        say({ id: "after", method: "playground/input", params: { request: message.id } });
      } else if (message.method === undefined) late.push(message);
      else if (message.id !== undefined) say({ id: message.id, result: null });
    });
    const served = answering(() => ({ text: "no" }));
    third_.model.use(served.feature);
    await third_.model.run("run");
    await vi.waitFor(() => expect(late).toHaveLength(2));
    expect(late.map((m) => [m.id, m.error?.code])).toEqual([
      ["early", -32600],
      ["after", -32600],
    ]);
    expect(served.told).toEqual([]);
  });

  it("holds the run's clock for the reader up to the row's hold, then times out; the run's own ceiling is never held", async () => {
    // Before the engine starts: a false clock begins at zero, and an engine that knew the real one would find
    // that time went backwards.
    vi.useFakeTimers();
    try {
      const worker = asking();
      const { model } = spokenModel({}, worker.hear);
      const { feature, told } = answering(() => new Promise(() => {}));
      model.use(feature);
      await model.ready;
      await model.activate().catch(() => {});
      const run = model.run("run");
      // The hold is ten minutes; then the output's own limit (5 s) runs on.
      await vi.advanceTimersByTimeAsync(600_000);
      expect(model.output("run").status).toBe("running");
      await vi.advanceTimersByTimeAsync(6_000);
      const done = await run;
      expect(done.outputs["run"]?.status).toBe("timeout");
      // A ceiling on the whole run is a wall: the reader's question does not stop it.
      model.update({ runTimeoutMs: 3_000 });
      const ceiling = model.run("run");
      await vi.advanceTimersByTimeAsync(10_000);
      expect((await ceiling).outputs["run"]?.status).toBe("timeout");
      expect(told).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("is one handler per row, for a run's request alone, and engine.on takes none", () => {
    const model = modelOf();
    let host!: FeatureHost;
    model.use(third("acme.h", (given) => (host = given)));
    const off = host.run.serve(METHOD.input, () => ({ eof: true as const }));
    expect(() => host.run.serve(METHOD.input, () => ({ eof: true as const }))).toThrow(TypeError);
    off();
    host.run.serve(METHOD.input, () => ({ eof: true as const }))();
    expect(() => host.run.serve(METHOD.configuration as never, () => [])).toThrow(TypeError);
    expect(() => host.run.serve({ ...METHOD.input } as never, () => ({ eof: true }))).toThrow(
      TypeError,
    );
    expect(() => host.engine.on(METHOD.input as never, () => ({ eof: true }))).toThrow(TypeError);
    expect(() => host.engine.on(METHOD.items as never, () => {})).toThrow(TypeError);
  });
});

/**
 * The members of `FeatureHost` and who uses each (D117): a built-in feature (`core/features/<name>.ts`),
 * a consumer's site feature (`tests/consumers/**`), or, for the site's counterpart of a power a
 * built-in feature has that the kernel does not reserve, the place that power is used. A member
 * with none goes; the comment of each names its user.
 */
const USERS: Readonly<
  Record<
    string,
    { features?: readonly string[]; site?: true; counterpart?: { in: string; text: string } }
  >
> = {
  model: {
    features: [
      "autorun",
      "cells",
      "degradations",
      "diff",
      "examples",
      "input",
      "lsp",
      "marks",
      "session",
      "share",
      "stored",
    ],
  },
  onOptions: { features: ["cells", "hints", "marks", "notes", "preload", "stored"] },
  options: {
    features: [
      "argv",
      "autorun",
      "cells",
      "examples",
      "input",
      "lsp",
      "marks",
      "session",
      "share",
      "stored",
    ],
  },
  package: { features: ["degradations", "examples"] },
  slice: {
    features: ["cells", "degradations", "diff", "input", "input-live", "lsp", "marks", "session"],
  },
  "document.contribute": { features: ["cells"], site: true },
  "document.onCode": { features: ["stored"] },
  "document.composed": { features: ["cells", "lsp", "session"] },
  "document.told": { features: ["steps"], site: true },
  "run.beforeRun": { counterpart: { in: "features/session.ts", text: "core.beforeRun(" } },
  "run.inputs": { features: ["argv", "input", "session"] },
  "run.serve": { features: ["input-live"] },
  "run.session": { features: ["session"] },
  "outputs.invalidate": { features: ["session"] },
  hold: { counterpart: { in: "features/autorun.ts", text: "core.hold(" } },
  "editor.part": { features: ["lsp", "marks"] },
  "engine.call": { features: ["session"], site: true },
  "engine.tell": { features: ["session"] },
  "engine.on": { counterpart: { in: "lsp-session.ts", text: "link.on(" } },
  "engine.onReady": { features: ["degradations"] },
  emit: { features: ["input", "input-live", "lsp", "marks"], site: true },
  state: { features: ["input-live"], site: true },
  onReset: { features: ["input", "session", "stored"] },
  onDispose: { features: ["autorun", "cells", "lsp", "marks", "session", "stored"] },
};

it("the document's list of what a site's feature is not given is the core port's members (D229)", () => {
  let port: readonly string[] = [];
  const install = (_host: FeatureHost, core: CorePort) => {
    port = Object.keys(core);
  };
  modelOf().use(coreFeature({ name: "corelist", install }));
  const text = readFileSync(join(import.meta.dirname, "../../../docs/architecture.md"), "utf8");
  const list = text.split("**What a site's feature is not given.**")[1]?.split("\n## ")[0] ?? "";
  // The first cell of each row, its names in code.
  const named = [...list.matchAll(/^\| (`[^|]+) \|/gm)].flatMap(([, cell = ""]) =>
    [...cell.matchAll(/`(\w+)`/g)].map(([, name]) => name),
  );
  expect(named.toSorted()).toEqual(port.toSorted());
});

describe("the members of FeatureHost (D117)", () => {
  const core = join(import.meta.dirname, "..");
  const read = (path: string) => readFileSync(path, "utf8");
  const sites = [join(import.meta.dirname, "../../../tests/consumers/vite/src/ext/count.ts")].map(
    read,
  );
  const whole = read(join(import.meta.dirname, "feature.ts"));
  const declared = whole.slice(whole.indexOf("export interface FeatureHost"));

  /** Every function or leaf of the host an installed feature is given, by its path. */
  function members(): string[] {
    let host!: FeatureHost;
    const model = modelOf();
    model.use(third("acme.walk", (given) => (host = given)));
    const out: string[] = [];
    const walk = (value: object, path: string): void => {
      for (const key of Object.keys(value).sort()) {
        const at = path === "" ? key : `${path}.${key}`;
        const member = (value as Record<string, unknown>)[key];
        if (typeof member === "object" && member !== null && key !== "model") walk(member, at);
        else out.push(at);
      }
    };
    walk(host, "");
    return out.sort();
  }

  it("are exactly the ones listed, each with a user", () => {
    expect(members()).toEqual(Object.keys(USERS).sort());
  });

  it("each is used where its row says, and its comment names that user", () => {
    for (const [path, row] of Object.entries(USERS)) {
      const used = new RegExp(`\\bhost\\.${path.replace(".", "\\.")}\\b`);
      for (const name of row.features ?? [])
        expect(used.test(read(join(core, "features", `${name}.ts`))), `${path} in ${name}`).toBe(
          true,
        );
      if (row.site)
        expect(
          sites.some((text) => used.test(text)),
          `${path} in a site`,
        ).toBe(true);
      if (row.counterpart)
        expect(read(join(core, row.counterpart.in)), path).toContain(row.counterpart.text);
      // The comment before its declaration.
      const last = path.split(".").at(-1) ?? path;
      const at = declared.search(new RegExp(`^ +(?:readonly )?${last}\\b[<(:]`, "m"));
      expect(at, `${path} is declared`).toBeGreaterThan(0);
      const comment = declared.slice(declared.lastIndexOf("/**", at), at);
      if (row.counterpart) expect(comment, path).toContain("counterpart");
      for (const name of path === "model" ? [] : (row.features ?? []))
        expect(comment, `${path}'s comment names ${name}`).toContain(
          `\`${name.replace("stored", "storage")}\``,
        );
      if (row.site) expect(comment, `${path}'s comment names a site`).toMatch(/site's feature/);
    }
  });
});
