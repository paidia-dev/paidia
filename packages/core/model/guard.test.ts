/**
 * What the page's own code throws (docs/plan.md D229): a feature's functions, its `install`, a listener
 * and a control's press. It is reported once with the feature's name, and the playground goes on.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EngineState } from "../../kernel/engine.ts";
import { type Manifest, METHOD, PlaygroundError } from "../../protocol/index.ts";
import { Cells } from "../cells.ts";
import { control, defineControl } from "../controls/control.ts";
import { createPlayground, type Model } from "../facade.ts";
import { onLocales, registerLocale } from "../i18n.ts";
import { fakeLanguage, fakeRegistry } from "../kernel-fake.ts";
import { onPreference, prefer } from "../preferences.ts";
import { createStore } from "../store.ts";
import { configure } from "../../kernel/index.ts";
import type { EditorAdapter } from "../editor.ts";
import { type CorePort, coreFeature } from "./core-port.ts";
import type { Feature, FeatureHost } from "./feature.ts";
import { createModel } from "./model.ts";
import type { PlaygroundOptions } from "./types.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const reported: string[] = [];
vi.stubGlobal("reportError", (error: Error) => void reported.push(error.message));
/** What was reported since the last call. */
const said = () => reported.splice(0);

const models: Model[] = [];
afterEach(() => {
  for (const m of models.splice(0)) m.dispose();
  said();
});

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

let scopes = 0;
function rig(
  options: Partial<PlaygroundOptions> = {},
  make: (options: PlaygroundOptions) => Model = createModel,
) {
  const states = new Set<(state: EngineState) => void>();
  const texts = new Set<(text: string) => void>();
  const engine = {
    state: { kind: "idle" } as EngineState,
    download: { variant: 0, runtime: "wasm", bytes: 1 },
    downloadOf: () => ({ variant: 0, runtime: "wasm", bytes: 1 }),
    remoteWorkers: [],
    negotiated: { host: [], worker: [] },
    stuck: () => false,
    onState(heard: (state: EngineState) => void) {
      states.add(heard);
      return () => states.delete(heard);
    },
    channel: {
      send(text: string) {
        const { id, method } = JSON.parse(text) as { id?: number; method?: string };
        if (method !== "initialize") return;
        const answer = JSON.stringify({ jsonrpc: "2.0", id, result: { capabilities: {} } });
        queueMicrotask(() => {
          for (const heard of [...texts]) heard(answer);
        });
      },
      subscribe: (heard: (text: string) => void) => texts.add(heard),
      unsubscribe: (heard: (text: string) => void) => texts.delete(heard),
    },
    async activate() {
      this.state = { kind: "ready", variant: 0 };
      for (const heard of [...states]) heard(this.state);
    },
    async produce() {
      return { status: "ok", items: [{ kind: "text/plain", data: "3" }] };
    },
    release() {},
    async reset() {},
    close() {},
  };
  const scope = `guard-${++scopes}`;
  const language = fakeLanguage({ manifest, engine });
  // The states the fake itself listens to are no connection's.
  const own = states.size;
  fakes.set(
    scope,
    fakeRegistry(async () => language),
  );
  const model = make({ language: "toy", code: "a", scope, ...options });
  models.push(model);
  return { model, listening: () => states.size - own };
}

const third = (name: string, install: (host: FeatureHost) => unknown, needs: Feature[] = []) => ({
  name,
  needs,
  install,
});

describe("a feature whose function throws", () => {
  const boom = (): never => {
    throw new Error("boom");
  };
  /** Each function a feature hands its host, and what stands where it would have given something. */
  const HOOKS: Record<string, (host: FeatureHost, run: () => never) => unknown> = {
    slice: (host, run) => host.slice({ n: 1 }, run),
    "document.contribute": (host, run) => host.document.contribute(run),
    "document.onCode": (host, run) => host.document.onCode(run),
    "run.beforeRun": (host, run) => host.run.beforeRun(run),
    "run.inputs": (host, run) => host.run.inputs(run),
    hold: (host, run) => host.hold(run),
    "engine.onReady": (host, run) => host.engine.onReady(run),
    state: (host, run) => host.state("acme--bad", run),
    onOptions: (host, run) => host.onOptions(run),
    onReset: (host, run) => host.onReset(run),
    onDispose: (host, run) => host.onDispose(run),
  };
  it.each(Object.keys(HOOKS))(
    "%s: is reported with its name, and all else goes on",
    async (hook) => {
      const { model, listening } = rig();
      const throws = vi.fn(boom);
      model.use(third("acme.bad", (host) => void HOOKS[hook]?.(host, throws)));
      const heard = new Set<string>();
      model.use(
        third("acme.good", (host) => {
          host.slice({ length: 0 }, () => ({ length: host.model.code.length }));
          host.state("acme--good", () => true);
          host.document.onCode(({ code }) => heard.add(`code ${code}`));
          host.onOptions((changed) => heard.add(`options ${[...changed]}`));
          host.onReset(() => void heard.add("reset"));
          host.onDispose(() => heard.add("dispose"));
        }),
      );
      model.code = "ab";
      model.update({ label: "l" });
      const run = await model.run("run").catch((error: Error) => error.message);
      await model.activate();
      await model.reset();
      expect(model.snapshot.ext?.["acme.good" as never]).toEqual({ length: 1 });
      expect(model.snapshot.states).toContain("acme--good");
      expect(listening()).toBeGreaterThan(0);
      model.dispose();
      expect(listening()).toBe(0);
      const all = ["code ab", "options label", "code a", "reset", "dispose"];
      expect([...heard].sort()).toEqual(all.sort());
      const message = `the feature "acme.bad" failed in ${hook}: boom`;
      // A run waits for the first two, which it cannot do without, and the third holds it back.
      if (hook === "document.contribute") expect(run).toBe(message);
      else if (hook === "run.beforeRun")
        expect(run).toMatchObject({ outputs: { run: { status: "failed", error: { message } } } });
      else if (hook === "hold") expect(run).toMatchObject({ outputs: {} });
      else expect(run).toMatchObject({ outputs: { run: { status: "ok" } } });
      expect(throws).toHaveBeenCalled();
      // A run says why it failed; a question is asked again and again, and is said once until it answers.
      const question = ["slice", "document.contribute", "hold", "state"].includes(hook);
      const times = hook === "run.beforeRun" ? 0 : question ? 1 : throws.mock.calls.length;
      expect(said()).toEqual(Array.from({ length: times }, () => message));
    },
  );
});

describe("a feature that cannot be installed", () => {
  it("leaves nothing behind, and says why again at a second use()", () => {
    const { model } = rig();
    const before = model.snapshot;
    const ended = vi.fn();
    const heard = vi.fn();
    const install = (host: FeatureHost) => {
      host.slice({ n: 1 });
      host.state("acme--half", () => true);
      host.document.contribute(() => ({ after: [{ name: "x", code: "x", provenance: "site" }] }));
      host.document.onCode(heard);
      host.engine.on(METHOD.diagnostics, heard);
      host.run.serve(METHOD.input, () => ({ eof: true as const }));
      host.onDispose(ended);
      throw new Error("no canvas here");
    };
    const half = third("acme.half", install, [third("acme.base", () => ({ base: true }))]);
    for (const times of [1, 2]) {
      expect(() => model.use(half)).toThrow("no canvas here");
      expect(ended).toHaveBeenCalledTimes(times);
    }
    const { version: _, ...now } = model.snapshot;
    expect(now).toEqual({ ...before, version: undefined });
    expect(model.installed("acme.half" as never)).toBeUndefined();
    expect(model.installed("acme.base" as never)).toEqual({ base: true });
    model.code = "b";
    expect(heard).not.toHaveBeenCalled();
    model.dispose();
    expect(ended).toHaveBeenCalledTimes(2);
  });

  it("nor does one of the core's own leave what the port gave it", () => {
    const { model } = rig();
    const install = (_host: FeatureHost, core: CorePort) => {
      core.remote(() => undefined);
      core.source({ rank: 1, lookup: async () => undefined });
      throw new Error("no");
    };
    for (let i = 0; i < 2; i++)
      expect(() => model.use(coreFeature({ name: "half", install }))).toThrow("no");
  });

  it("is a TypeError that names the features where they need each other", () => {
    const { model } = rig();
    const a: Feature = third("acme.a", () => ({}));
    const b = third("acme.b", () => ({}), [a]);
    Object.assign(a, { needs: [b] });
    expect(() => model.use(a)).toThrow(
      new TypeError('features that need each other: "acme.a" needs "acme.b" needs "acme.a"'),
    );
    expect(model.installed("acme.b" as never)).toBeUndefined();
  });

  it("is reported once with its name where the page's options asked for it", async () => {
    const feature = third("acme.broken", () => {
      throw new Error("no store");
    });
    configure({
      features: {
        "acme.broken": { when: { option: () => true }, load: async () => feature },
      },
    });
    const { model } = rig({}, createPlayground);
    await model.ready;
    model.update({ label: "l" });
    await model.run("run");
    expect(said()).toEqual(['the feature "acme.broken" was not installed: no store']);
  });
});

describe("a listener that throws", () => {
  const store = createStore<{ version: number; n: number }>({ n: 0 });
  const cells = new Cells();
  /** Each place that calls the page's listeners: how one is given, and what makes it call them. */
  const PLACES: Record<string, [(heard: () => void) => () => void, () => unknown]> = {
    store: [store.subscribe, () => store.commit({ n: store.get().n + 1 })],
    cells: [(heard) => cells.subscribe(heard), () => cells.register("a", rig().model as never)],
    i18n: [onLocales, () => registerLocale({ $lang: "de", run: "Los" })],
    preferences: [onPreference, () => prefer({ wrap: true })],
  };

  it.each(Object.keys(PLACES))("%s: is reported, and the next one hears", async (place) => {
    const [subscribe, change] = PLACES[place] as (typeof PLACES)[string];
    const heard = vi.fn();
    const offs = [
      subscribe(() => {
        throw new Error("listener");
      }),
      subscribe(heard),
    ];
    change();
    await Promise.resolve();
    expect(heard).toHaveBeenCalledOnce();
    expect(said()).toEqual(["listener"]);
    for (const off of offs) off();
  });

  it("dispose() lets the engine go, though the page's own editor throws as it is taken away", async () => {
    const { model, listening } = rig();
    const editor = {
      text: () => "a",
      selection: () => ({ from: 0, to: 0 }),
      destroy: () => {
        throw new Error("editor");
      },
    } as Partial<EditorAdapter> as EditorAdapter;
    await model.attach({} as HTMLElement, { editor: () => editor });
    model.dispose();
    expect(listening()).toBe(0);
    expect(model.editor).toBeUndefined();
    expect(said()).toEqual(["editor"]);
  });
});

describe("a control whose press throws", () => {
  it("is reported with its name; a refused run, which the output says, is not", async () => {
    const { model } = rig();
    const errors = [new PlaygroundError("foreign-code", "refused"), new Error("no network")];
    defineControl({
      name: "acme.send",
      state: () => ({ label: "Send" }),
      press: async () => {
        throw errors.shift();
      },
    });
    await control(model, "acme.send").press();
    expect(said()).toEqual([]);
    await control(model, "acme.send").press();
    expect(said()).toEqual(['the control "acme.send" failed: no network']);
  });
});
