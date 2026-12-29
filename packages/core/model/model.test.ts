/**
 * The model's modules (docs/plan.md D137), each on the kernel's connection over an engine the
 * test drives. What the whole playground does is in `../playground.test.ts`.
 */
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { EngineState } from "../../kernel/engine.ts";
import { readerToken } from "../../kernel/node.ts";
import { isReaderPress } from "../../kernel/reader.ts";
import type { Item, Manifest } from "../../protocol/index.ts";
import { Cells } from "../cells.ts";
import { applyTextChanges, diffText, type TextChange } from "../changes.ts";
import type { EditorAdapter, EditorOptions } from "../editor.ts";
import { cells } from "../features/cells.ts";
import { hints } from "../features/hints.ts";
import { input } from "../features/input.ts";
import { lsp } from "../features/lsp.ts";
import { storage } from "../features/stored.ts";
import { Highlighter } from "../highlight.ts";
import { fakeLanguage, fakeRegistry, noStorage } from "../kernel-fake.ts";
import { Conflict, type Program, type ProgramStorage, webStorage } from "../storage.ts";
import { createPlayground, type Model } from "../facade.ts";
import { createModel } from "./model.ts";
import { snapshotOf } from "./outputs.ts";
import { HIGHLIGHTER } from "./tokens.ts";
import { textSince } from "./source.ts";
import type { CodeChange, ResetUndo } from "./feature.ts";
import type { CellsKeys, InputKeys, LspKeys, PlaygroundOptions } from "./types.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

// The snapshots of outputs that the model's snapshot asks for, counted.
vi.mock("./outputs.ts", { spy: true });
// No event under Node is a reader's press: a test says which is.
vi.mock("../../kernel/reader.ts", { spy: true });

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
  outputs: [
    { id: "run", title: "Output", triggers: ["run"] },
    { id: "graph", title: "Graph", triggers: ["demand"] },
  ],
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
  /** What a produce of `output` streams, then answers. */
  items: (output: string) => Item[] = (output) => [{ kind: "text/plain", data: output }];

  readonly channel = {
    send: (text: string) => {
      const { id, method } = JSON.parse(text) as { id?: number; method?: string };
      if (method !== "initialize" || id === undefined) return;
      const answer = JSON.stringify({
        jsonrpc: "2.0",
        id,
        result: { capabilities: { hoverProvider: true } },
      });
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
  async produce(
    params: { output: string },
    stream: (items: Item[]) => void,
    _signal: unknown,
    limits: { onStep?: (step: string) => void },
  ) {
    limits.onStep?.("working");
    stream(this.items(params.output));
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

/**
 * An editor of the site's own, with no page: it holds the text, and `type` is the reader's typing.
 * It reports a change as the CodeMirror rungs do: a local one (`applyLocal`, `setText`) with its
 * edits, a remote one (`applyRemote`) as remote.
 */
function siteEditor() {
  let text = "";
  let options: EditorOptions | undefined;
  const write = (changes: readonly TextChange[], local: boolean) => {
    if (changes.length === 0) return;
    text = applyTextChanges(text, changes);
    if (local) options?.onLocalChange?.({ changes: [...changes], text, typed: false });
    options?.onChange?.({ text, remote: !local });
  };
  const editor: Partial<EditorAdapter> = {
    text: () => text,
    selection: () => ({ from: text.length, to: text.length }),
    destroy: () => {},
    applyRemote: (changes) => write(changes, false),
    applyLocal: (changes) => write(changes, true),
    setText: (next) => write(diffText(text, next), true),
  };
  return {
    make(given: EditorOptions): EditorAdapter {
      options = given;
      text = given.doc;
      return editor as EditorAdapter;
    },
    text: () => text,
    type(insert: string): void {
      const at = text.length;
      text += insert;
      options?.onLocalChange?.({ changes: [{ from: at, to: at, insert }], text, typed: true });
      options?.onChange?.({ text, remote: false });
    },
  };
}

let rigs = 0;
function rig(options: Partial<PlaygroundOptions> = {}, manifest = toy) {
  const engine = new FakeEngine();
  const scope = `model-${++rigs}`;
  const grammarData = {
    name: "toy",
    scopeName: "source.toy",
    patterns: [{ match: "\\blet\\b", name: "keyword.control.toy" }],
  };
  const language = fakeLanguage({ manifest, engine, grammarData });
  fakes.set(
    scope,
    fakeRegistry(async () => language),
  );
  const model = createModel({ language: "toy", code: "a", scope, ...options });
  models.push(model);
  return { model, engine };
}

describe("the options (D220)", () => {
  const fails = (act: () => unknown): string => {
    try {
      act();
    } catch (error) {
      expect(error).toBeInstanceOf(TypeError);
      return (error as Error).message;
    }
    return "";
  };

  it("are the ones of the table, each with a value that fits; else a TypeError names what is right", () => {
    const { model } = rig({ readOnly: true });
    const misspelt = { language: "toy", readonly: true } as never;
    expect(fails(() => createModel(misspelt))).toMatch(
      /^createModel\(\): unknown option "readonly": .*\blanguage\b.*\breadOnly\b/,
    );
    expect(fails(() => createPlayground(misspelt))).toMatch(/^createPlayground\(\): unknown/);
    expect(fails(() => createModel({} as never))).toContain("createModel({ language }): missing");
    const update = (changes: object) => fails(() => model.update(changes as never));
    expect(update({ readonly: true })).toMatch(
      /unknown option "readonly": (?!.*\blanguage\b).*readOnly/,
    );
    expect(update({ language: "b" })).toMatch(/"language": .*make a new playground/);
    // Nothing of a wrong call counts.
    expect(
      update({ label: "l", readOnly: false, live: 3, editor: "Plain", inputs: ["file"] }),
    ).toBe(
      [
        "update({ live }): fits none of 2 alternatives: expected one of shown, all, none; expected an array, got a number",
        "update({ editor }): expected one of none, plain, basic, full",
        "update({ inputs })[0]: expected one of stdin, argv, options",
      ].join("\n"),
    );
    expect(model.snapshot.readOnly).toBe(true);
    model.update({ readOnly: undefined });
    expect(model.snapshot.readOnly).toBe(false);
  });

  it("need the features that read them by the first run, on a model that loads none", async () => {
    const needs = /"dependsOn" needs the feature "cells".*import cellsFeature from @paidia\/core/;
    const { model } = rig({ dependsOn: ["nowhere"], argv: "-v" });
    await expect(model.run()).rejects.toThrow(needs);
    await expect(model.activate()).rejects.toThrow(needs);
    await expect(model.attach({} as HTMLElement)).rejects.toThrow(needs);
    model.use(cells);
    await expect(model.run()).rejects.toThrow('"argv" or "input"');
    model.use(input);
    await expect(model.run()).rejects.toMatchObject({ code: "dependency-missing" });
    // From then on an option is refused at once, and nothing of the call counts.
    expect(fails(() => model.update({ label: "l", bands: true }))).toContain("marksFeature");
    expect(model.dependsOn).toEqual(["nowhere"]);
    model.update({ bands: false, storage: "none", session: "s" });
  });
});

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

describe("cells of bare models", () => {
  it("builds on a model that `createModel` made, as on an id", async () => {
    const shared = new Cells();
    const a = rig({ id: "a", cells: shared, code: "one\ntwo" });
    const b = rig({ id: "b", cells: shared, code: "three", dependsOn: [a.model] });
    b.model.use(cells);
    await b.model.run("run");
    expect((b.model.snapshot as unknown as CellsKeys).uses).toEqual([{ id: "a", label: "a" }]);
    // The two lines of `a` come before `b`'s code.
    expect(b.model.firstLine).toBe(2);
  });
});

describe("the language server through a restart of the engine", () => {
  it("is starting while the engine restarts, and then what the restart made of it", async () => {
    const { model, engine } = rig();
    model.use(lsp);
    await model.activate();
    const server = () => model.snapshot.state.server;
    expect(server()).toBe("ready");
    engine.set({ kind: "restarting", reason: "a worker failed" });
    expect(server()).toBe("starting");
    // The engine replays `initialize` and the documents itself: the session goes on as it is.
    engine.set({ kind: "ready", variant: 0 });
    expect(server()).toBe("ready");
    engine.set({ kind: "restarting", reason: "a worker failed" });
    // The remote has no room yet for the worker that restarts.
    engine.set({ kind: "starting", queued: 1 });
    expect(server()).toBe("starting");
    engine.set({ kind: "failed", reason: "no room" });
    expect(server()).toBe("failed");
    engine.set({ kind: "restarting", reason: "a run after a failure" });
    engine.set({ kind: "ready", variant: 0 });
    expect(server()).toBe("ready");
  });

  it("is off before and after one where nothing asks for a server", async () => {
    const { model, engine } = rig();
    await model.run("run");
    engine.set({ kind: "restarting", reason: "a worker failed" });
    engine.set({ kind: "ready", variant: 0 });
    expect(model.snapshot.state.server).toBe("off");
  });
});

describe("the snapshot's slices", () => {
  it("cost what changed: typing builds no output, an output leaves the rest as it is", async () => {
    const { model } = rig();
    const page = siteEditor();
    await model.attach({} as HTMLElement, { editor: page.make });
    await model.run(["run", "graph"]);
    const ran = model.snapshot;
    expect(snapshotOf).toHaveBeenCalled();
    vi.mocked(snapshotOf).mockClear();
    page.type("b");
    const typed = model.snapshot;
    expect(snapshotOf).not.toHaveBeenCalled();
    expect(typed.code).toBe("ab");
    expect(typed.state.stale).toEqual(["run", "graph"]);
    expect(typed.outputs).toBe(ran.outputs);
    expect(typed.language).toBe(ran.language);
    await model.run("run");
    const again = model.snapshot;
    expect(vi.mocked(snapshotOf).mock.calls.every(([, id]) => id === "run")).toBe(true);
    expect(again.outputs["run"]).not.toBe(typed.outputs["run"]);
    expect(again.outputs["graph"]).toBe(typed.outputs["graph"]);
    expect(again.selection).toBe(typed.selection);
  });

  it("agree with each output at every event of a run, a failure, a seed and a reset", async () => {
    const { model, engine } = rig();
    const agree = () => {
      for (const id of ["run", "graph"])
        expect(model.snapshot.outputs[id]).toEqual(model.output(id));
    };
    const steps: (string | undefined)[] = [];
    model.subscribe(agree);
    model.addEventListener("playground-items", () => {
      agree();
      steps.push(model.snapshot.progress["run"]?.step);
    });
    await model.run("run");
    expect(steps).toEqual([undefined, "working", undefined]);
    // Progress is of what runs alone.
    expect(model.snapshot.progress).toEqual({});
    engine.items = () => {
      throw new Error("no");
    };
    await model.run("run");
    expect(model.snapshot.outputs["run"]).toMatchObject({ status: "failed" });
    agree();
    model.seed({ ...model.output("graph"), items: [{ kind: "text/plain", data: "kept" }] });
    await Promise.resolve().then(() => {});
    expect(model.snapshot.outputs["graph"]?.items).toHaveLength(1);
    agree();
    await model.reset();
    expect(model.snapshot.outputs["run"]).toMatchObject({ status: "idle", items: [] });
    agree();
  });

  it("say the key bindings as soon as they are switched", async () => {
    const { model } = rig();
    await model.ready;
    const heard = vi.fn();
    model.subscribe(heard);
    model.update({ keymap: "vim" });
    expect(model.snapshot.keymap).toBe("vim");
    await vi.waitFor(() => expect(heard).toHaveBeenCalledOnce());
  });

  it("say a state once: the same failure made again is no news", async () => {
    const { model, engine } = rig();
    await model.ready;
    const said: (string | undefined)[] = [];
    model.addEventListener("playground-state", () => said.push(model.state.error?.message));
    engine.set({ kind: "failed", reason: "no room" });
    engine.set({ kind: "failed", reason: "no room" });
    engine.set({ kind: "failed", reason: "gone" });
    expect(said).toEqual(["no room", "gone"]);
  });

  it("ask a feature for what it derives once when something moved, and not when nothing did", async () => {
    const { model } = rig();
    await model.ready;
    const derive = vi.fn(() => ({ long: model.code.length > 3 }));
    const slice = model.use({
      name: "acme.length",
      install: (host) => host.slice({ long: false, note: "" }, derive),
    });
    const other = model.use({ name: "acme.other", install: (host) => host.slice({ n: 0 }) });
    const { version } = slice;
    const ext = model.snapshot.ext;
    derive.mockClear();
    // The same code again: nothing moved.
    model.loadText("a");
    expect(derive).not.toHaveBeenCalled();
    // It moved, and what was derived says the same: asked, and the slice is as it was.
    model.loadText("ab");
    expect(derive).toHaveBeenCalledOnce();
    expect(slice.version).toBe(version);
    expect(model.snapshot.ext).toBe(ext);
    model.loadText("abcd");
    expect(slice.version).toBe(version + 1);
    expect(model.snapshot.ext?.["acme.length"]).toEqual({ long: true, note: "" });
    expect(model.snapshot.ext?.["acme.other"]).toBe(ext?.["acme.other"]);
    // Another feature's slice may be what it follows.
    derive.mockClear();
    other.set({ n: 1 });
    expect(derive).toHaveBeenCalledOnce();
    expect(slice.version).toBe(version + 1);
    // So may an option that no slice shows, and the tokens once they are there.
    model.update({ label: "Mine" });
    expect(derive).toHaveBeenCalledTimes(2);
    model.tokens();
    await vi.waitFor(() => expect(derive).toHaveBeenCalledTimes(3));
  });

  it("say the engine and the language server are off once the model is disposed, also in a restart", async () => {
    const { model, engine } = rig();
    model.use(lsp);
    await model.activate();
    await vi.waitFor(() => expect(model.snapshot.state.server).toBe("ready"));
    // The engine is shared: another playground's restart goes on after this one is gone.
    engine.set({ kind: "restarting", reason: "a worker stopped" });
    expect(model.snapshot.state.engine).toBe("restarting");
    model.dispose();
    expect(model.snapshot.state).toMatchObject({ engine: "idle", server: "off" });
    expect(model.snapshot.states).not.toContain("restarting");
  });

  it("have, after the model is disposed, what the features derive without it", async () => {
    // The cell's own disposal changes what it builds on: a cycle becomes a missing cell.
    const { model } = rig({ id: "a", cells: new Cells(), dependsOn: ["a"] });
    model.use(cells);
    model.use(lsp);
    await model.activate();
    const hover = () => (model.snapshot as unknown as LspKeys).capabilities.hover;
    expect(hover()).toBe(true);
    model.dispose();
    expect(hover()).toBe(false);
  });

  it("are selected as they are: no copy, and nothing compared below a part that is the same", async () => {
    const { model, engine } = rig();
    await model.run("run");
    const picked = model.select((s) => ({ outputs: s.outputs, code: s.code }));
    const before = picked.get();
    engine.items = () => [{ kind: "text/plain", data: "new" }];
    await model.run("run");
    expect(picked.get().outputs).toBe(model.snapshot.outputs);
    model.loadText("other");
    expect(picked.get()).toEqual({ outputs: model.snapshot.outputs, code: "other" });
    expect(picked.get().outputs).toBe(model.snapshot.outputs);
    expect(picked.get()).not.toBe(before);
    expect(model.select((s) => s).get()).toBe(model.snapshot);
  });
});

describe("a change applied for the reader with no editor", () => {
  it("is what the editor's would be: the snapshot, the code's listeners, the text's time and the language server follow it", async () => {
    const { model, engine } = rig({ code: "a" });
    const sent: string[] = [];
    const send = engine.channel.send;
    engine.channel.send = (text) => {
      sent.push(text);
      send(text);
    };
    model.use(lsp);
    await model.activate();
    await model.run("run");
    await vi.waitFor(() => expect(model.snapshot.state.server).toBe("ready"));
    const heard: unknown[] = [];
    model.use({
      name: "acme.listen",
      install: (host) => host.document.onCode((change) => heard.push(change)),
    });
    const before = model.snapshot;
    const since = textSince(model);
    await new Promise((resolve) => setTimeout(resolve, 2));
    model.applyChanges([{ from: 1, to: 1, insert: "b" }], { provenance: "reader" });
    expect(model.snapshot).not.toBe(before);
    expect(model.snapshot.code).toBe("ab");
    expect(model.snapshot.state.stale).toContain("run");
    expect(heard).toEqual([expect.objectContaining({ code: "ab", from: "editor" })]);
    expect(textSince(model)).toBeGreaterThan(since);
    await vi.waitFor(() =>
      expect(sent.filter((m) => m.includes("textDocument/didChange")).join()).toContain('"ab"'),
    );
  });
});

describe("a change of the code", () => {
  it("is the reader's as they type on after an edit that the editor refused (D229)", async () => {
    const { model } = rig();
    const page = siteEditor();
    let refuses = false;
    await model.attach({} as HTMLElement, {
      editor: (given) => {
        const made = page.make(given);
        const refused = (apply: (changes: readonly TextChange[]) => void) => {
          return (changes: readonly TextChange[]) => {
            apply(changes);
            if (refuses) throw new Error("not here");
          };
        };
        return Object.assign(made, {
          applyLocal: refused(made.applyLocal),
          applyRemote: refused(made.applyRemote),
        });
      },
    });
    const told: string[] = [];
    model.addEventListener("playground-change", ({ detail }) => told.push(detail.by));
    const insert = { from: 0, to: 0, insert: "x" };
    page.type("b");
    for (const provenance of ["reader", "foreign"] as const) {
      refuses = true;
      expect(() => model.applyChanges([insert], { provenance })).toThrow("not here");
      refuses = false;
      // The site's text becomes theirs with the next key, which the refused call has no part in.
      model.code = "s";
      expect(model.provenance).toBe("site");
      page.type("c");
      expect(model.provenance).toBe("reader");
      page.type("d");
    }
    expect(told).toEqual(Array.from({ length: 6 }, () => "reader"));
  });

  it("reaches the code's listeners once, by the same one with an editor or without", async () => {
    const heard = async (editor: boolean) => {
      const { model } = rig({ code: "a" });
      if (editor) await model.attach({} as HTMLElement, { editor: siteEditor().make });
      const told: [string, CodeChange["by"], CodeChange["from"], boolean][] = [];
      model.use({
        name: "acme.listen",
        install: (host) =>
          host.document.onCode((c) => told.push([c.code, c.by, c.from, c.changes !== undefined])),
      });
      model.applyChanges([{ from: 1, to: 1, insert: "R" }]);
      model.loadText("zz");
      model.code = "zz";
      model.code = "y";
      model.applyChanges([{ from: 0, to: 0, insert: "x" }], { provenance: "reader" });
      await model.reset();
      return told;
    };
    const told = [
      ["aR", "foreign", "model", true],
      ["zz", "site", "model", false],
      ["y", "site", "model", false],
      ["xy", "reader", "editor", true],
      ["a", "site", "model", false],
    ];
    expect(await heard(true)).toEqual(told);
    expect(await heard(false)).toEqual(told);
  });

  it("is told to the page as the reader's when their press opened a kept program", async () => {
    const kept = (text: string) => ({ language: "toy", files: [{ name: "main", text }] });
    const load = async (key: string) => (key === "k" ? undefined : kept(key));
    const { model } = rig({ storage: { ...noStorage(), load }, storageKey: "k" });
    const api = model.use(storage);
    const page = siteEditor();
    await model.attach({} as HTMLElement, { editor: page.make });
    const press = { by: new Event("click") };
    vi.mocked(isReaderPress).mockImplementation((by) => by === press.by);
    const told: unknown[] = [];
    let code = model.code;
    model.addEventListener("playground-change", ({ detail }) => {
      code = applyTextChanges(code, detail.changes);
      told.push([detail.by, detail.code, code]);
    });
    await api.openKey("b", "", press);
    await api.openKey("k", "fallback", press);
    // The page's own call is not told: it asked.
    await api.openKey("c", "");
    expect(model.code).toBe("c");
    expect(told).toEqual([
      ["reader", "b", "b"],
      ["reader", "fallback", "fallback"],
    ]);
  });
});

describe("a Reset undone (D171)", () => {
  const asking = {
    ...toy,
    outputs: [
      { id: "run", title: "Output", triggers: ["run"], takes: ["stdin", "argv"] },
      { id: "graph", title: "Graph", triggers: ["change"] },
    ],
  } as unknown as Manifest;
  /** A playground with an editor, whose reader has typed over the page's text and in a field. */
  const typed = async () => {
    const { model, engine } = rig({ inputs: true, argv: "-p" }, asking);
    const fields = model.use(input);
    const page = siteEditor();
    await model.attach({} as HTMLElement, { editor: page.make });
    page.type("b");
    fields.set("run", { stdin: "one", argv: "-r" });
    const values = () => (model.snapshot as unknown as InputKeys).input["run"];
    return { model, engine, page, fields, values };
  };

  it.each<[string, (model: Model, page: ReturnType<typeof siteEditor>) => void]>([
    ["site", (model) => model.loadText("site")],
    ["reader", (_model, page) => page.type("b")],
    ["foreign", (model) => model.loadText("link", { provenance: "foreign" })],
  ])("puts the text back as whose it was: %s", async (whose, write) => {
    for (const attached of [true, false]) {
      const { model } = rig();
      const page = siteEditor();
      await model.attach({} as HTMLElement, { editor: page.make });
      write(model, page);
      if (!attached) model.detach();
      const { code } = model;
      await model.run("run", { by: readerToken() });
      await model.reset();
      expect(model.snapshot).toMatchObject({ code: "a", provenance: "site", canUndoReset: true });
      expect(await model.undoReset()).toBe(true);
      expect(model.snapshot).toMatchObject({ code, provenance: whose, canUndoReset: false });
      // Nothing ran, and what the Reset cleared stays cleared.
      expect(model.output("run")).toMatchObject({ status: "idle", items: [] });
      expect(await model.undoReset()).toBe(false);
      expect(model.code).toBe(code);
    }
  });

  it("puts the reader's input back, also where the code was the page's", async () => {
    const { model, fields, values } = await typed();
    await model.reset();
    expect(values()).toMatchObject({ stdin: "", argv: "-p" });
    await model.undoReset();
    expect(model.code).toBe("ab");
    expect(values()).toMatchObject({ stdin: "one", argv: "-r" });

    model.code = "a";
    fields.set("run", { stdin: "two" });
    await model.reset();
    expect(model.snapshot.canUndoReset).toBe(true);
    await model.undoReset();
    expect(values()).toMatchObject({ stdin: "two" });
  });

  it("can be until the reader edits, a run starts, or the code is set, and not by a clock or an output that follows the code", async () => {
    const ends: ((made: Awaited<ReturnType<typeof typed>>) => unknown)[] = [
      ({ page }) => page.type("c"),
      ({ fields }) => fields.set("run", { stdin: "x" }),
      ({ model }) => model.run("run"),
      ({ model }) => (model.code = "z"),
      // Also to the text that is there: a key opened, another program of the site's.
      ({ model }) => (model.code = "a"),
      ({ model }) => model.applyChanges([{ from: 0, to: 0, insert: "r" }]),
      ({ model }) => model.dispose(),
    ];
    for (const end of ends) {
      const made = await typed();
      const { model } = made;
      await model.reset();
      model.update({ live: "all" });
      await vi.waitFor(() => expect(model.output("graph").status).toBe("idle"));
      await model.activate();
      await vi.waitFor(() => expect(model.output("graph").status).toBe("ok"));
      expect(model.snapshot.canUndoReset, String(end)).toBe(true);
      await end(made);
      expect(model.snapshot.canUndoReset, String(end)).toBe(false);
      const { code } = model;
      expect(await model.undoReset()).toBe(false);
      expect(model.code).toBe(code);
    }
  });

  it("is none where the Reset changed nothing, which leaves an earlier one's as it was", async () => {
    const { model } = rig();
    await model.reset();
    expect(model.snapshot.canUndoReset).toBe(false);
    model.code = "b";
    await model.reset();
    await model.reset();
    expect(await model.undoReset()).toBe(true);
    expect(model.code).toBe("b");
  });

  /** A playground of the reader's program `mine` in a site's store that deletes when `forget()` lets it. */
  const stored = async () => {
    const entries = new Map<string, Program & { version?: string }>();
    const asked: (() => void)[] = [];
    const store: ProgramStorage = {
      ...noStorage(),
      load: async (key) => entries.get(key),
      save: async (key = "", program) => {
        entries.set(key, structuredClone(program));
        return { key, updated: "" };
      },
      delete: async (key) => {
        await new Promise<void>((resolve) => asked.push(resolve));
        entries.delete(key);
      },
    };
    const program = (text: string) => ({ language: "toy", files: [{ name: "main", text }] });
    entries.set("k", {
      ...{ ...program("mine"), provenance: "reader", meta: { title: "T" } },
      version: "7",
    });
    const { model } = rig({ storage: store, storageKey: "k" });
    const page = siteEditor();
    model.use(storage);
    await vi.waitFor(() => expect(model.code).toBe("mine"));
    await model.attach({} as HTMLElement, { editor: page.make });
    /** A turn: the store was asked to delete, and has not yet. */
    const turn = () => new Promise((resolve) => setTimeout(resolve));
    const forget = async () => {
      await turn();
      for (const done of asked.splice(0)) done();
      await turn();
    };
    return { model, page, entries, program, forget };
  };

  it("puts the stored entry back at once, as it was, and tells a site's store of no reader", async () => {
    const { model, page, entries, program, forget } = await stored();
    const kept = () => entries.get("k");
    const reset = async () => {
      const done = model.reset();
      await forget();
      await done;
      expect(kept()).toBeUndefined();
    };
    // Another text than the kept one, as a link's is, which the store was never given.
    model.loadText("link", { provenance: "foreign" });
    await reset();
    await model.undoReset();
    expect(model.snapshot).toMatchObject({ code: "link", provenance: "foreign" });
    expect(kept()).toEqual({ ...program("mine"), meta: { title: "T" } });
    // An edit that waited to be saved, of the stranger's text: stored now, and as theirs.
    page.type("!");
    await reset();
    await model.undoReset();
    expect(kept()).toMatchObject({ files: [{ text: "link!" }], provenance: "foreign" });
    // Nothing kept, nothing to put back; and what is typed while the entry goes is not lost, nor
    // is a text the site sets meanwhile kept for it.
    const done = model.reset();
    page.type("b");
    const { flush } = await model.feature("storage");
    const saved = flush();
    model.code = "other";
    await forget();
    await Promise.all([done, saved]);
    expect(kept()).toMatchObject({ files: [{ text: "ab" }] });
    // What another tab saves is neither written over nor deleted, before the Reset or after it.
    const another = async () => {
      entries.set("k", program("another"));
      await flush();
      await forget();
      expect(kept()).toEqual(program("another"));
    };
    await reset();
    await another();
    await model.undoReset();
    expect(kept()).toEqual(program("another"));
    const again = model.reset();
    await forget();
    await again;
    expect(kept()).toEqual(program("another"));
  });

  it("leaves each kind of store with what the last act asks for, however slow it is", async () => {
    // A small generator with a seed: the same sequences each time.
    let seed = 171;
    const random = () => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
    const acts = [
      ...["type", "type", "type", "reset", "reset", "reset", "undo", "undo", "undo"],
      ...["flush", "site", "clear", "open", "open and type", "open and back", "another tab"],
    ] as const;
    // Each was wrong once.
    const known: (typeof acts)[number][][] = [
      ["type", "reset", "reset", "undo"],
      ["type", "reset", "undo", "reset", "undo"],
      ["type", "flush", "type", "reset", "reset", "undo"],
      ["type", "site"],
      ["open and type", "open"],
      ["type", "open and back", "type"],
      ["type", "reset", "undo", "site", "open and back"],
      ["type", "reset", "another tab", "reset", "undo"],
      ["type", "reset", "another tab", "undo"],
    ];
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });
    type Ms = ((call: "load" | "save" | "delete") => number) | "local";
    /** One sequence on a store whose calls take `ms()`; what is wrong at its end. */
    const play = async (
      ms: Ms,
      versions: boolean,
      given?: (typeof acts)[number][],
    ): Promise<string | undefined> => {
      const entries = new Map<string, Program & { version?: string }>();
      let count = 0;
      const answer = async (call: "load" | "save" | "delete") => {
        const wait = ms === "local" ? 0 : ms(call);
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      };
      const slow: ProgramStorage = {
        ...noStorage(),
        load: async (key) => {
          await answer("load");
          return entries.get(key);
        },
        save: async (key = "", program, expected) => {
          await answer("save");
          const version = versions ? { version: `v${++count}` } : {};
          if (
            versions &&
            expected !== undefined &&
            entries.get(key)?.version !== (expected ?? undefined)
          )
            throw new Conflict(key);
          entries.set(key, { ...program, ...version });
          return { key, updated: "", ...version };
        },
        delete: async (key) => {
          await answer("delete");
          entries.delete(key);
        },
      };
      const kept = new Map<string, string>();
      vi.stubGlobal("localStorage", {
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (key: string, value: string) => void kept.set(key, value),
        removeItem: (key: string) => void kept.delete(key),
      });
      const store = ms === "local" ? webStorage() : slow;
      const { model } = rig({ storage: ms === "local" ? "local" : slow, storageKey: "k" });
      const reader = siteEditor();
      model.use(storage);
      const wait = (time: number) => vi.advanceTimersByTimeAsync(time);
      await wait(3000);
      await model.attach({} as HTMLElement, { editor: reader.make });
      const api = await model.feature("storage");
      // What must hold: the code, the program of each key, and what an undo would give back.
      let [code, key] = ["a", "k"];
      const programs: Record<string, string | undefined> = {};
      // The keys that hold what this page has not shown, and what it could not keep because of that.
      const news = new Set<string>();
      const unkept: Record<string, string | undefined> = {};
      let before: { code: string; program: string | undefined } | undefined;
      const log: string[] = [];
      const sequence =
        given ?? Array.from({ length: 3 + Math.floor(random() * 8) }, () => pick(acts));
      for (const [i, act] of sequence.entries()) {
        const after = given ? 50 : pick([0, 50, 600, 1100]);
        log.push(`${act} ${after}`);
        const type = () => {
          reader.type(String(i));
          code += String(i);
          if (news.has(key)) unkept[key] = code;
          else programs[key] = code;
          before = undefined;
        };
        if (act === "type") type();
        else if (act === "reset") {
          void model.reset();
          const taken = news.has(key) ? unkept[key] : programs[key];
          if (code !== "a") before = { code, program: taken };
          else if (before) before.program = taken ?? before.program;
          code = "a";
          unkept[key] = undefined;
          if (!news.has(key)) programs[key] = undefined;
        } else if (act === "undo") {
          void model.undoReset();
          if (before) {
            code = before.code;
            if (news.has(key)) unkept[key] = before.program;
            else programs[key] ??= before.program;
          }
          before = undefined;
        } else if (act === "site") {
          code = given ? "site" : pick(["site", code]);
          model.code = code;
          before = undefined;
        } else if (act === "clear") {
          void api.clearStored();
          programs[key] = undefined;
          unkept[key] = undefined;
          news.delete(key);
          if (before) before.program = undefined;
        } else if (act === "another tab") {
          // Once this one's calls are answered: which of two at the same time wins is the store's.
          await wait(9000);
          programs[key] = `tab ${i}`;
          news.add(key);
          const file = { name: "main", text: `tab ${i}` };
          void store.save(key, { language: "toy", files: [file] });
          await wait(3000);
        } else if (act.startsWith("open")) {
          const next = key === "k" ? "other" : "k";
          const typing = act === "open and type";
          const fallback = typing ? code + String(i) : "a";
          const opened = [api.openKey(next, fallback)];
          await wait(after);
          let open = false;
          if (act === "open and back") opened.push(api.openKey(key, fallback));
          else
            void opened[0]?.then(() => {
              open = true;
            });
          await wait(0);
          // Until the text of the new key is there, the reader types into the old one's.
          if (typing && !open) type();
          let done = false;
          void Promise.all(opened).then(() => {
            done = true;
          });
          while (!done) await wait(50);
          if (act !== "open and back") key = next;
          code = unkept[key] ?? programs[key] ?? fallback;
          if (unkept[key] === undefined) news.delete(key);
          before = undefined;
        } else void api.flush();
        await wait(after);
      }
      await wait(30_000);
      const read = async (name: string) => {
        const entry = store.load(name);
        await wait(3000);
        return (await entry)?.files[0]?.text;
      };
      const is = [model.code, await read("k"), await read("other")];
      const want = [code, programs["k"], programs["other"]];
      model.dispose();
      return is.join() === want.join()
        ? undefined
        : `${log.join(", ")}: ${is.join()}, not ${want.join()}`;
    };
    const wrong: string[] = [];
    for (const [kind, ms, versions = false] of [
      ["localStorage", "local"],
      ["at once", () => 0],
      ["1.2 s", () => 1200],
      ["1.2 s, with versions", () => 1200, true],
      ["slow to save", (call: string) => (call === "save" ? 1200 : 100)],
      ["up to 1.2 s", () => random() * 1200],
    ] as const)
      for (const given of [...known, ...Array.from({ length: 30 }, () => undefined)]) {
        const found = await play(ms, versions, given);
        if (found) wrong.push(`${kind}: ${found}`);
      }
    expect(wrong).toEqual([]);
  });

  it("opens the key and the store that `update()` names (D220)", async () => {
    const asked: string[] = [];
    const store = (name: string): ProgramStorage => ({
      ...noStorage(),
      load: async (key) => void asked.push(`${name} ${key}`),
    });
    const { model } = rig({ storage: store("a"), storageKey: "k1" });
    model.use(storage);
    await vi.waitFor(() => expect(asked).toEqual(["a k1"]));
    model.update({ storage: store("b"), storageKey: "k2" });
    await vi.waitFor(() => expect(asked).toEqual(["a k1", "b k2"]));
  });

  it("sends the newest edit at once when the page is left, also beside a save that is not answered yet", async () => {
    const page = new EventTarget();
    /** The page is there while the feature looks for it, and not for the kernel, which would keep it. */
    const inPage = (act: () => void) => {
      for (const name of ["document", "window"]) vi.stubGlobal(name, page);
      act();
      vi.unstubAllGlobals();
    };
    const calls: { text: string | undefined; answer: () => void }[] = [];
    let held: string | undefined;
    const store: ProgramStorage = {
      ...noStorage(),
      save: async (key = "", program) => {
        const text = program.files[0]?.text;
        await new Promise<void>((answer) => calls.push({ text, answer }));
        held = text;
        return { key, updated: "" };
      },
    };
    const { model } = rig({ storage: store, storageKey: "k" });
    const reader = siteEditor();
    inPage(() => model.use(storage));
    await model.attach({} as HTMLElement, { editor: reader.make });
    const sent = () => calls.map((call) => call.text);
    const leave = () => page.dispatchEvent(new Event("pagehide"));
    reader.type("b");
    leave();
    expect(sent()).toEqual(["ab"]);
    reader.type("c");
    leave();
    expect(sent()).toEqual(["ab", "abc"]);
    // The page stayed, and the first save arrives last: the newest is said again after it.
    calls[1]?.answer();
    calls[0]?.answer();
    await vi.waitFor(() => expect(sent()).toEqual(["ab", "abc", "abc"]));
    calls[2]?.answer();
    await vi.waitFor(() => expect(held).toBe("abc"));
    // What the store did not take is given to it again.
    const { flush } = await model.feature("storage");
    const { save } = store;
    store.save = () => {
      throw new Error("full");
    };
    reader.type("d");
    await flush();
    store.save = save;
    leave();
    expect(sent().at(-1)).toBe("abcd");
    inPage(() => model.dispose());
  });

  it("asks each feature to put back what it took away, the last first", async () => {
    const { model } = rig();
    const told: string[] = [];
    const feature = (name: string, late: boolean) =>
      model.use({
        name,
        install: (host) =>
          void host.onReset(() => {
            told.push(`${name} took`);
            const undo = () => void told.push(`${name} put back`);
            return late ? Promise.resolve(undo) : undo;
          }),
      });
    feature("acme.late", true);
    feature("acme.one", false);
    feature("acme.two", false);
    // One that failed at the Reset has nothing to put back, and is no trouble to the undo.
    const failed = Promise.reject(new Error("gone"));
    model.use({ name: "acme.failed", install: (host) => void host.onReset(() => failed) });
    vi.stubGlobal("reportError", vi.fn());
    onTestFinished(() => void vi.unstubAllGlobals());
    await model.reset();
    expect(await model.undoReset()).toBe(true);
    expect(told).toEqual([
      ...["acme.late took", "acme.one took", "acme.two took"],
      ...["acme.two put back", "acme.one put back", "acme.late put back"],
    ]);
  });

  it("asks each, whatever another does: one that throws at the Reset or the undo", async () => {
    const { model } = rig();
    const told: string[] = [];
    const reported: string[] = [];
    vi.stubGlobal("reportError", (error: Error) => reported.push(error.message));
    onTestFinished(() => void vi.unstubAllGlobals());
    const fails = (what: string) => (): never => {
      throw new Error(what);
    };
    const hooks: (() => ResetUndo | Promise<ResetUndo>)[] = [
      fails("the hook"),
      async () => () => void told.push("late"),
      () => () => void told.push("at once"),
      () => fails("the undo"),
    ];
    for (const [i, hook] of hooks.entries())
      model.use({ name: `acme.hook${i}`, install: (host) => void host.onReset(hook) });
    await model.reset();
    expect(await model.undoReset()).toBe(true);
    expect(told).toEqual(["at once", "late"]);
    expect(reported).toEqual([
      'the feature "acme.hook0" failed in onReset: the hook',
      'the feature "acme.hook3" failed in the function that onReset gave: the undo',
    ]);
  });

  it("can be tried again where an extension of the editor kept the text out, and in a playground made read-only", async () => {
    const { model } = rig();
    const page = siteEditor();
    let out = false;
    await model.attach({} as HTMLElement, {
      editor: (given) => {
        const made = page.make(given);
        const { setText } = made;
        return Object.assign(made, {
          setText: (text: string) => void (out || setText(text)),
          setReadOnly: () => {},
        });
      },
    });
    page.type("b");
    await model.reset();
    out = true;
    expect(await model.undoReset()).toBe(false);
    expect(model.snapshot).toMatchObject({ code: "a", canUndoReset: true });
    out = false;
    model.update({ readOnly: true });
    expect(await model.undoReset()).toBe(true);
    expect(model.snapshot).toMatchObject({ code: "ab", provenance: "reader", canUndoReset: false });
  });
});

describe("the editor's history (D171)", () => {
  it("is in the snapshot as the editor says it, the same object while neither side changed", async () => {
    const { model } = rig();
    expect(model.snapshot.history).toBeUndefined();
    const page = siteEditor();
    const steps: string[] = [];
    let redoable = false;
    await model.attach({} as HTMLElement, {
      editor: (given) =>
        Object.assign(page.make(given), {
          setReadOnly: () => {},
          history: {
            get undoable() {
              return page.text() !== "a";
            },
            get redoable() {
              return redoable;
            },
            undo: () => void steps.push("undo"),
            redo: () => void steps.push("redo"),
          },
        }),
    });
    expect(model.snapshot.history).toEqual({ undo: false, redo: false });
    expect(model.undo()).toBe(false);
    page.type("b");
    const { history } = model.snapshot;
    expect(history).toEqual({ undo: true, redo: false });
    page.type("c");
    expect(model.snapshot.history).toBe(history);
    expect([model.undo(), model.redo()]).toEqual([true, false]);
    redoable = true;
    model.update({ readOnly: true });
    expect([model.undo(), model.redo()]).toEqual([false, false]);
    expect(steps).toEqual(["undo"]);
    model.detach();
    expect(model.snapshot.history).toBeUndefined();
  });
});

describe("an exercise's hints and solution (D172)", () => {
  const exercise = { hints: ["hint\r\none", " ", "hint two"], solution: "answer" };
  const none = { text: "answer", shown: false, used: false };
  const mine = (text: string) => ({ name: "main", text });

  it("are the page's words to the reader: in no document, request or stored entry, and no event tells them", async () => {
    const saved = vi.fn(async (key = "") => ({ key, updated: "" }));
    const store = { ...noStorage(), save: saved };
    const { model, engine } = rig({ ...exercise, prelude: "p", storage: store, storageKey: "k" });
    const page = siteEditor();
    const produce = vi.spyOn(engine, "produce");
    const send = vi.spyOn(engine.channel, "send");
    const told = vi.fn();
    const api = model.use(hints);
    model.use(lsp);
    const { document } = model.use({ name: "acme.host", install: (host) => host });
    const kept = model.use(storage);
    await model.attach({} as HTMLElement, { editor: page.make });
    model.onEvent(told);
    expect(api.next()).toBe(true);
    api.showSolution(true);
    expect(told).not.toHaveBeenCalled();
    await model.run("run", { by: readerToken() });
    page.type("b");
    await kept.flush();
    const params = produce.mock.calls.map(([given]) => given);
    const all = JSON.stringify([params, send.mock.calls, document.composed(), saved.mock.calls]);
    expect(document.composed().text).toBe("p\nab");
    expect(saved).toHaveBeenCalledOnce();
    for (const word of ["hint one", "hint\\none", "hint two", "answer"])
      expect(all).not.toContain(word);
  });

  it("open one after the other, and start closed when the page writes others", () => {
    const { model } = rig(exercise);
    expect(model.snapshot.hints).toBeUndefined();
    const api = model.use(hints);
    expect(model.snapshot.hints).toEqual({ shown: [], left: 2, solution: none });
    expect([api.next(), api.next(), api.next()]).toEqual([true, true, false]);
    api.showSolution(true);
    const open = { shown: ["hint\none", "hint two"], left: 0, solution: { ...none, shown: true } };
    expect(model.snapshot.hints).toEqual(open);
    // The same texts, as a framework gives them again at each render: what is open stays open.
    model.update({ hints: [...exercise.hints] });
    expect(model.snapshot.hints).toEqual(open);
    model.update({ hints: ["other"] });
    expect(model.snapshot.hints).toEqual({ ...open, shown: [], left: 1 });
    model.update({ solution: "better" });
    expect(model.snapshot.hints).toMatchObject({ solution: { text: "better", shown: false } });
    model.update({ hints: [" "], solution: "" });
    expect(model.snapshot.hints).toBeUndefined();
  });

  it("are closed by a Reset, and open again when it is undone", async () => {
    const { model } = rig(exercise);
    const api = model.use(hints);
    await model.reset();
    expect(model.snapshot.canUndoReset).toBe(false);
    api.next();
    api.showSolution(true);
    const open = model.snapshot.hints;
    await model.reset();
    expect(model.snapshot.hints).toEqual({ shown: [], left: 2, solution: none });
    await model.undoReset();
    expect(model.snapshot.hints).toEqual(open);
    // What was open of a text the page has changed since is not.
    await model.reset();
    model.update({ solution: "better" });
    await model.undoReset();
    expect(model.snapshot.hints).toMatchObject({ left: 1, solution: { shown: false } });
  });

  it("make the solution the code when the reader asks, and the store keeps what they wrote", async () => {
    const save = vi.fn(async (key = "") => ({ key, updated: "" }));
    const store = { ...noStorage(), save };
    const { model } = rig({ ...exercise, storage: store, storageKey: "k" });
    const page = siteEditor();
    const api = model.use(hints);
    const kept = model.use(storage);
    await model.attach({} as HTMLElement, { editor: page.make });
    page.type("b");
    expect(api.useSolution()).toBe(true);
    await kept.flush();
    expect(model.snapshot).toMatchObject({ code: "answer", provenance: "reader" });
    expect(save.mock.calls).toEqual([
      ["k", expect.objectContaining({ files: [mine("ab")] }), null],
    ]);
    page.type("!");
    await kept.flush();
    expect(save).toHaveBeenLastCalledWith(
      "k",
      expect.objectContaining({ files: [mine("answer!")] }),
      null,
    );
    model.update({ solution: undefined });
    expect(api.useSolution()).toBe(false);
  });

  it("give the reader's code back after the solution, until the code changes again", async () => {
    for (const attached of [true, false]) {
      const { model } = rig(exercise);
      const page = siteEditor();
      const api = model.use(hints);
      const used = () => model.snapshot.hints?.solution?.used;
      const told: string[] = [];
      model.addEventListener("playground-change", ({ detail: { by, code } }) => {
        told.push(`${by}: ${code}`);
      });
      expect(api.undoSolution()).toBe(false);
      await model.attach({} as HTMLElement, { editor: page.make });
      page.type("b");
      if (!attached) model.detach();
      told.length = 0;
      // The page hears a press as the reader's, and a call of its own as its own, with no editor too.
      const press = { by: new Event("click") };
      vi.mocked(isReaderPress).mockImplementation((by) => by === press.by);
      api.useSolution(press);
      expect(used()).toBe(true);
      // Neither a run nor a Reset that is undone ends it.
      await model.run("run");
      await model.reset();
      expect(used()).toBe(false);
      await model.undoReset(press);
      expect(used()).toBe(true);
      expect(api.undoSolution()).toBe(true);
      expect(model.snapshot).toMatchObject({ code: "ab", provenance: "reader" });
      expect(told).toEqual(["reader: answer", "site: a", "reader: answer", "site: ab"]);
      expect([used(), api.undoSolution()]).toEqual([false, false]);
      // Another solution from the page is not the one that was used.
      api.useSolution();
      model.update({ solution: "better" });
      expect([used(), api.undoSolution(), model.code]).toEqual([false, false, "answer"]);
      api.useSolution();
      model.code = "other";
      expect([used(), api.undoSolution(), model.code]).toEqual([false, false, "other"]);
    }
  });

  it("keep their solution as the code when a stored program is found after it", async () => {
    let found = (_program: Program) => {};
    const load = vi.fn(() => new Promise<Program>((resolve) => (found = resolve)));
    const { model } = rig({ ...exercise, storage: { ...noStorage(), load }, storageKey: "k" });
    model.use(storage);
    const api = model.use(hints);
    await vi.waitFor(() => expect(load).toHaveBeenCalled());
    api.useSolution();
    found({ language: "toy", files: [mine("stored")], provenance: "reader" });
    await model.attach({} as HTMLElement, { editor: siteEditor().make });
    expect(model.code).toBe("answer");
  });
});

describe("the tokens", () => {
  it("a page with no fixed part does not ask for the highlighter, and one with a part does", async () => {
    const load = vi.spyOn(HIGHLIGHTER, "load");
    onTestFinished(() => load.mockRestore());
    const none = rig({ code: "let x" });
    await none.model.ready;
    expect(none.model.snapshot.fixed).toEqual({});
    await new Promise((done) => setTimeout(done));
    expect(load).not.toHaveBeenCalled();
    const some = rig({ code: "let x", shown: ["after"], afterCode: "let y" });
    await some.model.ready;
    expect(some.model.snapshot.fixed.after?.text).toBe("let y");
    await vi.waitFor(() => expect(load).toHaveBeenCalled());
  });

  it("with the colours off nothing asks for the highlighter, an editor included; on again, it comes (D228)", async () => {
    const load = vi.spyOn(HIGHLIGHTER, "load");
    onTestFinished(() => load.mockRestore());
    const { model } = rig({
      code: "let x",
      shown: ["prelude"],
      prelude: "let y",
      disable: ["syntax-highlighting"],
    });
    const make = vi.fn(siteEditor().make);
    await model.attach({} as HTMLElement, { editor: make });
    expect(model.tokens()).toEqual([]);
    expect(model.snapshot.fixed.prelude?.tokens).toEqual([]);
    expect(make.mock.calls[0]?.[0]).not.toHaveProperty("highlighter");
    expect(make.mock.calls[0]?.[0].disabled).toEqual(new Set(["syntax-highlighting"]));
    expect(load).not.toHaveBeenCalled();
    model.update({ disable: [] });
    await vi.waitFor(() => expect(model.tokens()).toHaveLength(1));
  });

  it("a language that is not read by lines has no line numbers, whatever else the page turns off (D259)", async () => {
    const { model } = rig({ disable: ["hover"] }, { ...toy, editor: { lineNumbers: false } });
    const make = vi.fn(siteEditor().make);
    await model.attach({} as HTMLElement, { editor: make });
    expect(make.mock.calls[0]?.[0].disabled).toEqual(new Set(["hover", "line-numbers"]));
    expect(model.snapshot.disable).toEqual(["hover", "line-numbers"]);
  });

  it("a language's long lines wrap, unless the page or the reader says otherwise (D259)", async () => {
    const wrapping = { ...toy, editor: { wrap: true } };
    const { model } = rig({}, wrapping);
    const make = vi.fn(siteEditor().make);
    await model.attach({} as HTMLElement, { editor: make });
    expect(make.mock.calls[0]?.[0].wrap).toBe(true);
    const seen = [model.snapshot.wrap];
    for (const wrap of [false, undefined]) {
      model.update({ wrap });
      seen.push(model.snapshot.wrap);
    }
    expect(seen).toEqual([true, false, true]);
    const { model: refused } = rig({ wrap: false }, wrapping);
    await refused.ready;
    expect(refused.snapshot.wrap).toBe(false);
  });

  it("are made once a change, when they are read, and announced once when they can be", async () => {
    const { model } = rig({ code: "let x" });
    const settled = () => new Promise((done) => setTimeout(done));
    await model.ready;
    await settled();
    const tokenize = vi.spyOn(Highlighter.prototype, "tokenize");
    const told = vi.fn();
    model.subscribe(told);
    const none = model.tokens();
    expect(none).toEqual([]);
    expect(model.tokens()).toBe(none);
    await vi.waitFor(() => expect(told).toHaveBeenCalled());
    await settled();
    expect(told).toHaveBeenCalledOnce();
    // Nobody read them since: nothing was tokenized.
    expect(tokenize).not.toHaveBeenCalled();
    const first = model.tokens();
    expect(first).toEqual([{ from: 0, to: 3, classes: "pg-t-keyword" }]);
    model.update({ setup: "hidden" });
    expect(model.tokens()).toBe(first);
    expect(tokenize).toHaveBeenCalledOnce();
    model.loadText("x let");
    model.loadText("xy let");
    expect(tokenize).toHaveBeenCalledOnce();
    expect(model.tokens()).toEqual([{ from: 3, to: 6, classes: "pg-t-keyword" }]);
    expect(model.tokens()).toBe(model.tokens());
    expect(tokenize).toHaveBeenCalledTimes(2);
    tokenize.mockRestore();
  });
});

describe("the words of the editor", () => {
  it("are left to it: the language's name, and the key of why no server answers", async () => {
    const given = async (options: Partial<PlaygroundOptions>, manifest = toy) => {
      const { model, engine } = rig(options, manifest);
      const make = vi.fn(siteEditor().make);
      await model.attach({} as HTMLElement, { editor: make });
      return { model, engine, editor: make.mock.calls[0]?.[0] as EditorOptions };
    };
    const { model, engine, editor } = await given({});
    expect(editor).toMatchObject({ name: "Toy" });
    expect(editor).not.toHaveProperty("label");
    expect(editor.unavailable?.()).toBe("nothingYet");
    model.use(lsp);
    await model.activate();
    engine.set({ kind: "restarting", reason: "a worker failed" });
    expect(editor.unavailable?.()).toBe("hoverServerStarting");
    const workers = [{ id: "w", serves: ["outputs"], variants: [] }];
    const bare = await given({ label: "Mine" }, { ...toy, workers } as unknown as Manifest);
    expect(bare.editor).toMatchObject({ label: "Mine" });
    expect(bare.editor.unavailable?.()).toBe("hoverNoServer");
  });
});
