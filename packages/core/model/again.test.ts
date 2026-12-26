/**
 * What did not load is asked for again (docs/plan.md D247), over an engine that counts what starts it:
 * at the reader's next turn, and once at the browser's `online`, and a second attempt runs no code.
 */
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { PlaygroundError } from "../../protocol/index.ts";
import { createPlayground, type Model } from "../facade.ts";
import { control, loadControl, playgroundFailure, playgroundStatus } from "../controls/index.ts";
import { createTranslator } from "../i18n.ts";
import { applyTextChanges, type TextChange } from "../changes.ts";
import type { EditorAdapter, EditorOptions } from "../editor.ts";
import { FEATURES } from "../features/table.ts";
import { fakeLanguage, fakeRegistry } from "../kernel-fake.ts";
import type { Program, ProgramStorage } from "../storage.ts";
import type { PlaygroundOptions } from "./types.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
/** The playgrounds that wait to run by themselves. */
const enlisted = vi.hoisted(() => [] as unknown[]);
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
  autorunGate: async () => ({
    permits: () => true,
    enlist: (entry: unknown) => {
      enlisted.push(entry);
      return () => {};
    },
  }),
}));

const models: Model[] = [];
afterEach(() => {
  for (const m of models.splice(0)) m.dispose();
  enlisted.length = 0;
  vi.restoreAllMocks();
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
};

/** An engine that answers each run with the code it was given, and counts its starts. */
class FakeEngine {
  state: { kind: string; variant?: number } = { kind: "idle" };
  starts = 0;
  readonly runs: string[] = [];
  readonly download = { variant: 0, runtime: "wasm", bytes: 1 };
  readonly remoteWorkers: string[] = [];
  readonly remote = undefined;
  readonly negotiated = { host: [], worker: [] };
  readonly #states = new Set<(state: unknown) => void>();
  readonly #texts = new Set<(text: string) => void>();
  #document = "";
  readonly channel = {
    send: (text: string) => {
      const { id, method, params } = JSON.parse(text);
      if (method === "textDocument/didOpen") this.#document = params.textDocument.text;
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
  onState(handler: (state: unknown) => void) {
    this.#states.add(handler);
    return () => this.#states.delete(handler);
  }
  #set(state: { kind: string; variant?: number }) {
    this.state = state;
    for (const handler of [...this.#states]) handler(state);
  }
  async activate() {
    if (this.state.kind === "ready") return;
    this.starts++;
    this.#set({ kind: "ready", variant: 0 });
  }
  async produce() {
    this.runs.push(this.#document);
    return { status: "ok", items: [{ kind: "text/plain", data: this.#document }] };
  }
  release() {}
  async reset() {}
  close() {
    this.#set({ kind: "idle" });
  }
}

/** A playground whose package does not come the first `misses` times it is asked for. */
function rig(misses: number, options: Partial<PlaygroundOptions> = {}, comes?: Promise<void>) {
  const engine = new FakeEngine();
  const language = fakeLanguage({ manifest: toy as never, engine: engine as never });
  const scope = `again-${models.length}-${Math.random()}`;
  const asked = { times: 0 };
  fakes.set(
    scope,
    fakeRegistry(async () => {
      if (++asked.times <= misses) throw new PlaygroundError("network", "index.json: refused");
      await comes;
      return language;
    }),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
  const model = createPlayground({ language: "toy", code: "the page's", scope, ...options });
  models.push(model);
  return { model, engine, asked };
}

/** The feature `name`'s file does not come once. */
function missOnce(name: string): void {
  const row = FEATURES.find((f) => f.name === name) as { load: () => Promise<unknown> };
  const load = row.load;
  let missed = false;
  row.load = () => {
    if (missed) return load();
    missed = true;
    return Promise.reject(new TypeError("Failed to fetch dynamically imported module"));
  };
  onTestFinished(() => {
    row.load = load;
  });
}

/** Long enough for what comes to have been acted on. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

/** A store that holds one program. */
function kept(text: string) {
  const saved: Program[] = [];
  const store: ProgramStorage = {
    list: async () => ({ entries: [] }),
    load: async () => ({ language: "toy", files: [{ name: "main", text }], provenance: "reader" }),
    save: async (key, program) => {
      saved.push(program);
      return { key: key ?? "k", updated: "" };
    },
    delete: async () => {},
  };
  return { store, saved };
}

/** Gives `model` an editor; what it returns types a text there. */
async function typist(model: Model): Promise<(code: string) => void> {
  let told: EditorOptions | undefined;
  let text = model.code;
  const editor = {
    text: () => text,
    selection: () => ({ from: 0, to: 0 }),
    applyRemote: (changes: readonly TextChange[]) => {
      text = applyTextChanges(text, changes);
      told?.onChange?.({ text, remote: true });
    },
    setText: (next: string) => {
      text = next;
      told?.onChange?.({ text, remote: false });
    },
    destroy: () => {},
  } as unknown as EditorAdapter;
  await model.attach({} as HTMLElement, {
    editor: (options) => {
      told = options;
      return editor;
    },
  });
  return (code) => {
    text = code;
    told?.onChange?.({ text, remote: false });
  };
}

describe("what did not load is asked for again (D247)", () => {
  it("asks for the package at the next run, which gives the output of the program kept in the store", async () => {
    const { store, saved } = kept("the reader's");
    const { model, engine } = rig(1, { storage: store, storageKey: "k" });
    const first = model.ready;
    await expect(first).rejects.toMatchObject({ code: "network" });
    expect(model.state.package).toBe("failed");

    const result = await model.run();
    expect(result.outputs["run"]?.status).toBe("ok");
    expect(model.state).toMatchObject({ package: "loaded" });
    expect(model.state.error).toBeUndefined();
    await expect(model.ready).resolves.toBeUndefined();
    expect(model.code).toBe("the reader's");
    expect(engine.runs).toEqual(["the reader's"]);
    expect(saved).toEqual([]);
  });

  it("asks once when the browser is online again, not in a loop, and runs nothing", async () => {
    const { model, engine, asked } = rig(2, { live: "all" });
    await model.ready.catch(() => {});
    online();
    await model.ready.catch(() => {});
    expect(asked.times).toBe(2);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(asked.times).toBe(2);
    online();
    await model.ready;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect([engine.starts, engine.runs]).toEqual([0, []]);
  });

  it("asks once more after an attempt, the first one too, that failed while the browser came online", async () => {
    const first = rig(1);
    online();
    await vi.waitFor(() => expect(first.model.state.package).toBe("loaded"));
    const { model } = rig(2);
    await model.ready.catch(() => {});
    // The reader's press asks; the network is back before the refusal is known.
    const run = model.run();
    online();
    await run.catch(() => {});
    await model.ready;
    expect(model.state.package).toBe("loaded");
    // Not in a loop: one more for one `online`.
    const lost = rig(9);
    await lost.model.ready.catch(() => {});
    const again = lost.model.run();
    online();
    await again.catch(() => {});
    await settled();
    expect(lost.asked.times).toBe(3);
  });

  it("shows Stop from the press of Run on, and one pressed before the package came runs nothing later", async () => {
    let come = () => {};
    const { model, engine } = rig(0, {}, new Promise((resolve) => (come = resolve)));
    const stop = control(model, "stop");
    const t = createTranslator("en");
    expect(stop.state(t).hidden).toBe(true);
    const run = model.run();
    expect(model.state.waiting).toBe(true);
    expect(stop.state(t)).toMatchObject({ label: "Stop" });
    expect(playgroundStatus(model, t)).toBe("Downloading the language…");
    await stop.press();
    expect((await run).outputs).toEqual({});
    expect(model.state.waiting).toBeUndefined();
    come();
    await model.ready;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect([engine.starts, engine.runs]).toEqual([0, []]);
  });

  it("says below the code that a press failed for an error of the page's own, until the next press", async () => {
    vi.stubGlobal("reportError", () => {});
    onTestFinished(() => void vi.stubGlobal("reportError", undefined));
    const { model } = rig(0);
    await model.ready;
    const t = createTranslator("en");
    const reset = vi
      .spyOn(model, "reset")
      .mockRejectedValueOnce(new TypeError("x is not a function"));
    const press = () => control(model, "reset").press();
    await press();
    expect(playgroundFailure(model, t)).toBe(
      "That did not work. Load the page again if it does not work the next time either.",
    );
    await press();
    expect(reset).toHaveBeenCalledTimes(2);
    expect(playgroundFailure(model, t)).toBeUndefined();
  });

  it("asks for a feature whose file did not come at the next turn, and shows what its store holds", async () => {
    missOnce("storage");
    const said: string[] = [];
    vi.stubGlobal("reportError", (error: Error) => said.push(error.message));
    onTestFinished(() => void vi.stubGlobal("reportError", undefined));
    const { store } = kept("the reader's");
    const { model, engine } = rig(0, { storage: store, storageKey: "k" });
    await model.ready;
    expect(model.installed("storage")).toBeUndefined();
    expect(model.code).toBe("the page's");
    expect(said).toHaveLength(1);
    online();
    await vi.waitFor(() => expect(model.code).toBe("the reader's"));
    expect(engine.starts).toBe(0);
  });

  it("runs what a store holds that came with the press, and says so of the output", async () => {
    missOnce("storage");
    vi.stubGlobal("reportError", () => {});
    onTestFinished(() => void vi.stubGlobal("reportError", undefined));
    const { store } = kept("the reader's");
    const { model, engine } = rig(0, { storage: store, storageKey: "k" });
    await model.ready;
    const run = model.run();
    // Stop ends this wait too.
    expect(model.state.waiting).toBe(true);
    await run;
    expect(engine.runs).toEqual(["the reader's"]);
    expect(model.output("run").code).toBe("the reader's");
  });

  it("asks which to keep where a store that comes after the reader typed holds another program", async () => {
    missOnce("storage");
    vi.stubGlobal("reportError", () => {});
    onTestFinished(() => void vi.stubGlobal("reportError", undefined));
    const { store, saved } = kept("an hour's work");
    const { model } = rig(0, { storage: store, storageKey: "k" });
    await model.ready;
    const type = await typist(model);
    type("x");
    expect(model.state.notKept).toBe("failed");
    online();
    // Without another key: what was typed before the store was there is an edit.
    await vi.waitFor(() => expect(model.state.notKept).toBe("conflict"), 3000);
    type("xy");
    model.dispose();
    await settled();
    expect([model.code, saved]).toEqual(["xy", []]);
  });

  it.each([
    ["nothing", undefined],
    ["another program", "an hour's work"],
  ])(
    "takes no text that the site set since the reader typed for theirs, where the store that comes holds %s",
    async (_, holds) => {
      missOnce("storage");
      vi.stubGlobal("reportError", () => {});
      onTestFinished(() => void vi.stubGlobal("reportError", undefined));
      const { store, saved } = kept(holds ?? "");
      if (holds === undefined) store.load = async () => undefined;
      const { model } = rig(0, { storage: store, storageKey: "k" });
      await model.ready;
      const type = await typist(model);
      type("typed");
      model.code = "the site's";
      online();
      await vi.waitFor(() => expect(model.installed("storage")).toBeDefined());
      await settled();
      await model.installed("storage")?.flush();
      expect([model.code, saved, model.state.notKept]).toEqual(["the site's", [], undefined]);
    },
  );

  it.each(["a Reset", "a shown solution"])(
    "takes the reader's text for theirs that the undo of %s put back before the store came",
    async (what) => {
      missOnce("storage");
      vi.stubGlobal("reportError", () => {});
      onTestFinished(() => void vi.stubGlobal("reportError", undefined));
      const { store, saved } = kept("");
      store.load = async () => undefined;
      const { model } = rig(0, { storage: store, storageKey: "k", solution: "the solution" });
      await model.ready;
      const type = await typist(model);
      type("typed");
      if (what === "a Reset") {
        await model.reset();
        await model.undoReset();
      } else {
        const hints = await model.feature("hints");
        hints.useSolution();
        hints.undoSolution();
      }
      expect(model.code).toBe("typed");
      online();
      await vi.waitFor(() => expect(model.installed("storage")).toBeDefined());
      await settled();
      await model.installed("storage")?.flush();
      expect([saved.map((program) => program.files[0]?.text), model.state.notKept]).toEqual([
        ["typed"],
        undefined,
      ]);
    },
  );

  it("starts no marked playground by itself at a second attempt, of its own file or of the package", async () => {
    vi.stubGlobal("reportError", () => {});
    onTestFinished(() => void vi.stubGlobal("reportError", undefined));
    const mark = { autorun: { near: {} as Element, code: "the page's" } };
    await rig(0, mark).model.ready;
    await vi.waitFor(() => expect(enlisted).toHaveLength(1));
    const late = rig(1, mark).model;
    await late.ready.catch(() => {});
    missOnce("autorun");
    const own = rig(0, mark).model;
    await own.ready;
    online();
    await Promise.all([late.ready, own.ready]);
    await settled();
    expect(enlisted).toHaveLength(1);
  });

  it("asks for no package before a mark's file has come, so none comes after the package failed", async () => {
    const row = FEATURES.find((f) => f.name === "autorun") as { load: () => Promise<unknown> };
    const { load } = row;
    onTestFinished(() => {
      row.load = load;
    });
    let come = () => {};
    const slow = new Promise<void>((resolve) => (come = resolve));
    row.load = () => slow.then(load);
    const mark = { autorun: { near: {} as Element, code: "the page's" } };
    const { model, asked } = rig(1, mark);
    await settled();
    expect(asked.times).toBe(0);
    come();
    await model.ready.catch(() => {});
    online();
    await model.ready;
    await settled();
    expect([asked.times, enlisted]).toEqual([3, []]);
  });

  it("shows Stop from the press of Check on, which ends its wait", async () => {
    let come = () => {};
    const slow = new Promise<void>((resolve) => (come = resolve));
    const { model, engine } = rig(0, { tests: "t" }, slow);
    const t = createTranslator("en");
    await loadControl("check");
    const press = control(model, "check").press();
    expect(control(model, "stop").state(t)).toMatchObject({ label: "Stop" });
    expect(control(model, "check").state(t)).toMatchObject({ busy: true });
    expect(playgroundStatus(model, t)).toBe("Downloading the language…");
    await control(model, "stop").press();
    await press;
    expect(model.state.waiting).toBeUndefined();
    come();
    await model.ready;
    await settled();
    expect(engine.starts).toBe(0);
  });

  it("takes a press or the focus anywhere in the element as the reader's turn", async () => {
    const element = Object.assign(new EventTarget(), {
      getAttributeNames: () => [],
      getAttribute: () => null,
    });
    const { model, asked } = rig(2, { element });
    await model.ready.catch(() => {});
    element.dispatchEvent(new Event("pointerdown"));
    await model.ready.catch(() => {});
    expect(asked.times).toBe(2);
    element.dispatchEvent(new Event("focusin"));
    await model.ready;
    expect(model.state.package).toBe("loaded");
  });

  it("shows the results the page seeded once the package came at the second attempt", async () => {
    const { model } = rig(1);
    model.seed({
      snapshot: 1,
      language: "toy",
      output: "run",
      status: "ok",
      items: [{ kind: "text/plain", data: "before" }],
    } as never);
    await model.ready.catch(() => {});
    online();
    await model.ready;
    await vi.waitFor(() => expect(model.output("run").items).toHaveLength(1));
  });
});

/** The browser's `online`; under Node the global object has no events, so the listener is called by name. */
function online(): void {
  for (const listener of [...listeners]) listener();
}
const listeners = new Set<() => void>();
vi.stubGlobal("addEventListener", (type: string, listener: () => void) => {
  if (type === "online") listeners.add(listener);
});
vi.stubGlobal("removeEventListener", (_type: string, listener: () => void) => {
  listeners.delete(listener);
});
