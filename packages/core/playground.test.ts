import { createHash } from "node:crypto";
import { cp, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { assemble, type ManifestSource } from "../build/assemble.ts";
import { Precomputer } from "../build/precompute.ts";
import { mintAutorun } from "../kernel/admit.ts";
import { readerToken } from "../kernel/node.ts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toStorable } from "../data/snapshot.ts";
import type { Item, Manifest, OutputDecl } from "../protocol/index.ts";
import { ErrorCodes, MAX_MESSAGE_LENGTH, PlaygroundError } from "../protocol/index.ts";
import { Cells } from "./cells.ts";
import { applyTextChanges } from "./changes.ts";
import { control, failureText, loadControl } from "./controls/index.ts";
import { createTranslator } from "./i18n.ts";
import type { EngineState } from "../kernel/engine.ts";
import type * as Reader from "../kernel/reader.ts";
import { createPlayground, type PlaygroundModel, type PlaygroundOptions } from "./facade.ts";
import { configure } from "../kernel/config.ts";
import { RpcError, Timeout } from "../kernel/rpc.ts";
import { askedBy } from "./runs.ts";
import type { Program, ProgramStorage } from "./storage.ts";
import type { EditorAdapter, EditorOptions } from "./editor.ts";
import { fakeLanguage, fakeRegistry } from "./kernel-fake.ts";
import { languageFrom } from "./features/node-rig.ts";
import { FEATURES } from "./features/table.ts";
import { type CorePort, coreFeature } from "./model/core-port.ts";
import type { FeatureHost } from "./model/feature.ts";
import { createModel } from "./model/model.ts";

/** Stands for the reader's press under Node (D115). */
const reader = readerToken();

// The kernel's connection and admission run for real, over each rig's registry (by scope); the
// engine's channel answers the session's `initialize` and nothing else.
const fakes = vi.hoisted(() => ({
  registries: new Map<string, unknown>(),
}));
/** Whether each element named as a remote's host was named as the question's button. */
const questions = vi.hoisted(() => [] as boolean[]);
/** The events that stand for the reader's own in an editor (`turnsTo`, D249). */
const turns = vi.hoisted(() => new WeakSet<object>());
/** The events that stand for a press of the reader's while it is new, which a test ends (`inspect`). */
const clicks = vi.hoisted(() => new Set<unknown>());
vi.mock("../kernel/reader.ts", async (original) => {
  const real = await original<typeof Reader>();
  return {
    ...real,
    turnsTo: (by: unknown) => turns.has(by as object),
    inspect: (by: unknown, now = performance.now()) =>
      clicks.has(by)
        ? {
            event: by,
            stamp: now,
            acts: new Set(["run"]),
            chord: false,
            hosts: new Set(),
            asked: new Set(),
          }
        : real.inspect(by, now),
    nameHost: (element: Element, host: string, question?: boolean) => {
      questions.push(question === true);
      return real.nameHost(element, host, question);
    },
  };
});
vi.mock("../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.registries.get(scope),
}));

afterEach(() => vi.useRealTimers());

interface Produced {
  output: string;
  trigger: string;
  firstLine?: number;
  range?: unknown;
  stdin?: string;
}

/** An engine that answers what the test says, and counts what it was asked. */
class FakeEngine {
  state: EngineState = { kind: "idle" };
  failure: unknown;
  readonly activations: number[] = [];
  readonly produced: Produced[] = [];
  readonly actions: unknown[] = [];
  readonly sent: string[] = [];
  readonly listeners = new Set<(s: EngineState) => void>();
  readonly download = { variant: 0, runtime: "wasm", bytes: 1000 };
  /** Whether its language came to no end of checking the text (D208), and which runs said that somebody asks. */
  held = false;
  readonly anew: (boolean | undefined)[] = [];
  stuck() {
    return this.held;
  }
  /** The language server's worker adds 500 bytes to the outputs worker's 1000 (D113). */
  downloadOf(roles: readonly string[]) {
    return { ...this.download, bytes: roles.includes("lsp") ? 1500 : 1000 };
  }
  /** The roles each `activate` named. */
  readonly roles: (readonly string[] | undefined)[] = [];
  /** The workers that would run on the remote now, and the remote (D93): none unless a test sets them. */
  remoteWorkers: string[] = [];
  remote: { name: string; host: string } | undefined;
  negotiated: { host: string[]; worker: string[] } = { host: [], worker: [] };
  /** What a produce does: resolves with items after `delay` ms, or throws. */
  handler: (p: Produced, emit: (items: Item[]) => void, signal?: AbortSignal) => Promise<unknown> =
    async (p) => ({
      status: "ok",
      items: [{ kind: "text/plain", data: `${p.output}:${p.trigger}` }],
    });
  activateError: Error | undefined;
  /** How long a worker says it had each run, in ms (D191). */
  took = 0;
  readonly #handlers = new Set<(text: string) => void>();
  readonly channel = {
    send: (text: string) => {
      this.sent.push(text);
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
  /** A worker's notification. */
  say(method: string, params: unknown) {
    const text = JSON.stringify({ jsonrpc: "2.0", method, params });
    for (const handler of [...this.#handlers]) handler(text);
  }
  onState(h: (s: EngineState) => void) {
    this.listeners.add(h);
    return () => this.listeners.delete(h);
  }
  set(state: EngineState) {
    this.state = state;
    for (const h of [...this.listeners]) h(state);
  }
  async activate(roles?: readonly string[]) {
    this.roles.push(roles);
    this.activations.push(Date.now());
    if (this.activateError) {
      this.failure = this.activateError;
      this.set({ kind: "failed", reason: this.activateError.message });
      throw this.activateError;
    }
    this.set({ kind: "loading", loaded: 0, total: 10 });
    await Promise.resolve();
    this.set({ kind: "starting" });
    await Promise.resolve();
    this.set({ kind: "ready", variant: 0 });
  }
  async produce(
    params: Produced & { textDocument: unknown },
    onItems: (items: Item[]) => void,
    signal?: AbortSignal,
    { took, anew }: { took?: (ms: number) => void; anew?: boolean } = {},
  ) {
    this.produced.push(params);
    this.anew.push(anew);
    const answer = await this.handler(params, onItems, signal);
    took?.(this.took);
    return answer;
  }
  async action(params: unknown) {
    this.actions.push(params);
    return { status: "ok", items: [{ kind: "text/plain", data: "acted" }] };
  }
  release() {}
  async reset() {}
  close() {
    this.set({ kind: "idle" });
  }
}

const outputs: OutputDecl[] = [
  { id: "run", title: "Output", triggers: ["run"] },
  { id: "lines", title: "Lines", triggers: ["change"] },
  { id: "tree", title: "Tree", triggers: ["demand"] },
  { id: "both", title: "Both", triggers: ["run", "demand"] },
] as OutputDecl[];

function manifest(extra: Partial<Manifest> = {}): Manifest {
  return {
    manifest: 1,
    id: "toy",
    name: "Toy",
    version: "1",
    aliases: ["t"],
    extensions: [".toy"],
    grammar: { scopeName: "source.toy", path: "g.json" },
    workers: [{ id: "w", serves: ["lsp", "outputs"], variants: [] }],
    outputs,
    examples: [],
    license: "MIT",
    ...extra,
  } as unknown as Manifest;
}

interface Rig {
  pg: PlaygroundModel;
  engine: FakeEngine;
  /** How many times the playground told the language the reader agreed to a remote (D93). */
  allowed(): number;
}

let rigs = 0;

function rig(options: Partial<PlaygroundOptions> = {}, m: Manifest = manifest()): Rig {
  const engine = new FakeEngine();
  let allowed = 0;
  const language = fakeLanguage({
    manifest: m,
    engine,
    grammarData: {
      name: "toy",
      scopeName: "source.toy",
      patterns: [{ match: "\\blet\\b", name: "keyword.control.toy" }],
    },
    allowRemote: () => {
      allowed++;
    },
  });
  const scope = `rig-${++rigs}`;
  fakes.registries.set(
    scope,
    fakeRegistry(async (name) => {
      if (name !== "toy" && name !== "t")
        throw new PlaygroundError("package-not-found", `no playground package for "${name}"`);
      return language;
    }),
  );
  const pg = createPlayground({ language: "toy", code: "let x = 1", scope, ...options });
  return {
    pg,
    engine,
    allowed: () => allowed,
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

/** An editor the reader types into: `type()` tells the model, `hold()` keeps it in the editor. */
async function typist(pg: PlaygroundModel) {
  let text = "";
  let told: EditorOptions | undefined;
  const editor: Partial<EditorAdapter> = {
    text: () => text,
    selection: () => ({ from: text.length, to: text.length }),
    applyRemote: (changes) => {
      for (const c of [...changes].reverse())
        text = text.slice(0, c.from) + c.insert + text.slice(c.to);
    },
    setText: (next) => {
      text = next;
      told?.onChange?.({ text, remote: true });
    },
    destroy: () => {
      text = "";
    },
  };
  await pg.attach({} as HTMLElement, {
    editor: (given) => {
      told = given;
      text = given.doc;
      return editor as EditorAdapter;
    },
  });
  return {
    type(insert: string) {
      const at = text.length;
      text += insert;
      told?.onLocalChange?.({ changes: [{ from: at, to: at, insert }], text, typed: true });
      told?.onChange?.({ text, remote: false });
    },
    hold(insert: string) {
      text += insert;
    },
  };
}

describe("the model: loading", () => {
  it("knows the package, and starts nothing", async () => {
    const { pg, engine } = rig();
    expect(pg.state.package).toBe("loading");
    expect(pg.outputs).toEqual([]);
    await pg.ready;
    expect(pg.state).toMatchObject({ package: "loaded", engine: "idle", server: "off" });
    expect(pg.language).toMatchObject({ id: "toy", name: "Toy", download: 1000 });
    expect(pg.outputs.map((o) => o.id)).toEqual(["run", "lines", "tree", "both"]);
    // Queries answer from what runs: nothing.
    expect(await (await pg.feature("lsp")).hover(0)).toBeNull();
    expect(await (await pg.feature("lsp")).inlayHints()).toEqual([]);
    expect(pg.snapshot.diagnostics).toEqual([]);
    expect(engine.activations).toHaveLength(0);
  });

  it("reaches a feature's methods only through feature(); its snapshot keys are there from the start (D137)", async () => {
    const { pg } = rig();
    const gone = [
      ...["hover", "inlayHints", "diagnosticsSettled", "complete", "signatureHelp", "definition"],
      ...["references", "highlights", "foldingRanges", "codeActions", "applyCodeAction", "format"],
      ...["rename", "command", "mark", "link", "diff", "pin", "examples", "flush", "clearStored"],
      ...["openKey", "shareLink", "nameRemoteHost", "diagnostics", "capabilities", "marked"],
      ...["linked", "hovered", "uses"],
    ];
    expect(gone.filter((name) => name in pg)).toEqual([]);
    expect(pg.snapshot).toMatchObject({ diagnostics: [], marked: [], uses: [] });
    expect(typeof (await pg.feature("lsp")).hover).toBe("function");
  });

  it("rejects what needs a package that failed, instead of hanging", async () => {
    const { pg } = rig({ language: "nope" });
    await expect(pg.ready).rejects.toMatchObject({ code: "package-not-found" });
    expect(pg.state.package).toBe("failed");
    expect(pg.state.error?.code).toBe("package-not-found");
    await expect(pg.run()).rejects.toMatchObject({ code: "package-not-found" });
    await expect(pg.activate()).rejects.toMatchObject({ code: "package-not-found" });
  });

  it("says the server is none for a package without one", async () => {
    const m = manifest({ workers: [{ id: "w", serves: ["outputs"], variants: [] }] } as never);
    const { pg } = rig({}, m);
    await pg.ready;
    expect(pg.state.server).toBe("none");
  });

  it("answers every call with one error once disposed, before its package came or after (D229)", async () => {
    const gone = new PlaygroundError("cancelled", "the playground was disposed");
    const calls = (pg: ReturnType<typeof rig>["pg"]) =>
      [
        pg.ready,
        pg.run("run"),
        pg.act({ output: "run", item: "i", action: "a" }),
        pg.activate(),
        pg.feature("examples"),
      ].map((call: Promise<unknown>) => expect(call).rejects.toEqual(gone));
    for (const after of [false, true]) {
      const { pg } = rig();
      if (after) await pg.ready;
      // Under way as it goes, and asked for afterwards.
      const during = after ? [] : [pg.ready, pg.run("run"), pg.activate()];
      const ended = during.map((call) => expect(call).rejects.toEqual(gone));
      await Promise.resolve();
      pg.dispose();
      await Promise.all([...ended, ...calls(pg)]);
    }
  });
});

describe("the model: running", () => {
  it("runs what Run runs, and answers with the run and each snapshot", async () => {
    const { pg, engine } = rig();
    const events: { output: string; final: boolean; status: string; by: string }[] = [];
    pg.addEventListener("playground-items", (e) =>
      events.push({
        output: e.detail.output,
        final: e.detail.final,
        status: e.detail.status,
        by: e.detail.run.by,
      }),
    );
    const run = pg.run();
    const result = await run;
    expect(Object.keys(result.outputs)).toEqual(["run", "both"]);
    expect(result.run).toMatchObject({ id: run.id, by: "site", trigger: "run" });
    expect(run.id).toMatch(/^run-/);
    expect(result.outputs["run"]).toMatchObject({
      snapshot: 1,
      output: "run",
      language: "toy",
      status: "ok",
      code: "let x = 1",
      firstLine: 0,
    });
    expect(result.outputs["run"]?.documentHash).toBeTypeOf("string");
    expect(result.outputs["run"]?.items).toEqual([{ kind: "text/plain", data: "run:run" }]);
    expect(engine.produced.map((p) => p.output)).toEqual(["run", "both"]);
    expect(events.filter((e) => e.output === "run")).toEqual([
      { output: "run", final: false, status: "running", by: "site" },
      { output: "run", final: true, status: "ok", by: "site" },
    ]);
    expect(pg.state.engine).toBe("ready");
  });

  it("says how long the run of each output took, once its worker answered (D191)", async () => {
    const { pg, engine } = rig();
    const told: unknown[] = [];
    pg.addEventListener("playground-items", (event) => told.push(event.detail.ms));
    engine.took = 12.3;
    const { outputs } = await pg.run();
    expect([outputs["run"]?.ms, outputs["both"]?.ms]).toEqual([13, 13]);
    expect(told).toEqual([undefined, 13, undefined, 13]);
    // An item's action is no run of the output.
    engine.took = 99;
    await pg.act({ output: "run", item: "x", action: "go" }).catch(() => {});
    expect(pg.output("run").ms).toBe(13);
    engine.handler = async () => {
      throw new Error("it stopped");
    };
    expect((await pg.run("run")).outputs["run"]).not.toHaveProperty("ms");
  });

  it("waits for the engine only where a run or activate() asked for it, and a press meanwhile waits for the same start (D12)", async () => {
    const { pg, engine } = rig();
    const scope = `rig-${rigs}`;
    const beside = createPlayground({ language: "toy", code: "b", scope });
    const third = createPlayground({ language: "toy", code: "c", scope });
    const all = [pg, beside, third];
    await Promise.all(all.map((one) => one.ready));
    let come = () => {};
    const files = new Promise<void>((resolve) => {
      come = resolve;
    });
    engine.activate = async () => {
      if (engine.state.kind === "idle") engine.set({ kind: "loading", loaded: 0, total: 10 });
      await files;
      engine.set({ kind: "ready", variant: 0 });
    };
    const waits = () => all.map((one) => one.state.awaitsEngine);
    const first = pg.run("run");
    await vi.waitFor(() => expect(beside.state.engine).toBe("loading"));
    expect(waits()).toEqual([true, undefined, undefined]);
    const second = beside.run("run");
    const activated = third.activate();
    await vi.waitFor(() => expect(waits()).toEqual([true, true, true]));
    come();
    const results = await Promise.all([first, second]);
    await activated;
    expect(results.map((r) => r.outputs["run"]?.status)).toEqual(["ok", "ok"]);
    expect(waits()).toEqual([undefined, undefined, undefined]);
  });

  it("says that its check was stopped, and gives the text again for a run asked for alone (D208)", async () => {
    const { pg, engine } = rig({ live: ["lines"] });
    await pg.run("run");
    expect(pg.state).not.toHaveProperty("stuck");
    engine.held = true;
    engine.set({ kind: "restarting", reason: "a check did not end" });
    expect(pg.state.stuck).toBe(true);
    engine.set({ kind: "ready", variant: 0 });
    pg.showing("lines");
    await vi.waitFor(() => expect(engine.produced.map((p) => p.output)).toEqual(["run", "lines"]));
    expect(engine.anew).toEqual([true, false]);
    pg.dispose();
    expect(pg.state).not.toHaveProperty("stuck");
  });

  it("runs one output by its own trigger, with the reader named", async () => {
    const { pg, engine } = rig();
    const result = await pg.run("tree", { by: reader });
    expect(result.run).toMatchObject({ by: "reader", trigger: "demand" });
    expect(engine.produced[0]).toMatchObject({ output: "tree", trigger: "demand" });
    await expect(pg.run("nope")).rejects.toThrow(RangeError);
  });

  it("sends the tests, and keeps where the code starts in what ran", async () => {
    const { pg, engine } = rig({ setup: "let a = 1", prelude: "let b = 2\nlet c = 3", tests: "T" });
    await pg.run("run");
    expect(engine.produced[0]).toMatchObject({ tests: "T" });
    expect((await pg.run("run")).outputs["run"]?.firstLine).toBe(3);
  });

  it("sends stdin, argv and options only to the outputs that declare them (D84)", async () => {
    const m = manifest({
      outputs: [
        {
          id: "run",
          title: "Output",
          triggers: ["run"],
          takes: ["stdin", "argv"],
          options: [
            {
              id: "mode",
              title: "Mode",
              values: [
                { id: "a", title: "A" },
                { id: "b", title: "B" },
              ],
            },
          ],
        },
        { id: "plain", title: "Plain", triggers: ["run"] },
      ] as OutputDecl[],
    });
    const { pg, engine } = rig({}, m);
    await pg.run(undefined, { stdin: "in", argv: ["-n", "2"], options: { mode: "b", other: "x" } });
    expect(engine.produced).toHaveLength(2);
    expect(engine.produced[0]).toMatchObject({
      output: "run",
      stdin: "in",
      argv: ["-n", "2"],
      options: { mode: "b" },
    });
    expect(engine.produced[1]).not.toHaveProperty("stdin");
    expect(engine.produced[1]).not.toHaveProperty("argv");
    expect(engine.produced[1]).not.toHaveProperty("options");
    // Outputs of the package say what they take; the model passes the data on.
    expect(pg.outputs[0]).toMatchObject({ takes: ["stdin", "argv"] });
  });

  it("sends the page's `stdin` to each run of an output that takes it, the option live (D152)", async () => {
    const m = manifest({
      outputs: [
        { id: "run", title: "Output", triggers: ["run"], takes: ["stdin"] },
        { id: "plain", title: "Plain", triggers: ["run"] },
      ] as OutputDecl[],
    });
    const { pg, engine } = rig({ stdin: "page" }, m);
    await pg.run();
    expect(engine.produced[0]).toMatchObject({ output: "run", stdin: "page" });
    expect(engine.produced[1]).not.toHaveProperty("stdin");
    pg.update({ stdin: "later" });
    await pg.run("run", { stdin: "call" });
    await pg.run("run");
    expect(engine.produced.slice(2).map((p) => (p as { stdin?: string }).stdin)).toEqual([
      "call",
      "later",
    ]);
  });

  it("sends the page's `args` with every run of their output, whoever starts it, and makes its result stale with new ones (D252)", async () => {
    const m = manifest({
      outputs: [
        { id: "run", title: "Output", triggers: ["run"] },
        { id: "lines", title: "Lines", triggers: ["change"] },
        { id: "other", title: "Other", triggers: ["change"] },
        { id: "plain", title: "Plain", triggers: ["run"] },
      ] as OutputDecl[],
    });
    vi.useFakeTimers();
    const { pg, engine } = rig({ live: "all", args: { run: { n: 1 }, lines: 1 } }, m);
    const sent = () =>
      engine.produced.splice(0).map((p) => [p.output, (p as { args?: unknown }).args]);
    const pause = () => vi.advanceTimersByTimeAsync(500);
    await pg.activate();
    await pause();
    expect(sent()).toEqual([
      ["lines", 1],
      ["other", undefined],
    ]);
    await pg.run("run");
    await pg.run(["run", "plain"], { args: null });
    expect(sent()).toEqual([
      ["run", { n: 1 }],
      ["run", null],
      ["plain", null],
    ]);
    // Only what is new for an output says anything of its result, and only that output is produced again.
    const plain = pg.output("plain");
    pg.update({ args: { run: { n: 1 }, lines: 2, plain: 3 } });
    expect([...pg.state.stale].sort()).toEqual(["lines", "plain"]);
    expect(pg.isStale(plain)).toBe(true);
    await pause();
    expect(sent()).toEqual([["lines", 2]]);
    // With the ones before again, the result is of them.
    pg.update({ args: { run: { n: 1 }, lines: 2 } });
    expect(pg.state.stale).toEqual([]);
    pg.update({ args: undefined });
    await pg.run("run");
    expect(sent()).toContainEqual(["run", undefined]);
    expect(() => pg.update({ args: 5 as never })).toThrow(TypeError);
  });

  it("sends the `args` as they are once the engine is there, and keeps with a given result those it was given beside (D252)", async () => {
    const { pg, engine } = rig({ args: { run: 1 } });
    const run = pg.run("run");
    pg.update({ args: { run: 2 } });
    await run;
    expect((engine.produced[0] as { args?: unknown }).args).toBe(2);
    expect(pg.state.stale).toEqual([]);
    const items: Item[] = [{ kind: "text/plain", data: "2" }];
    pg.seed({
      snapshot: 1,
      output: "both",
      language: "toy",
      items,
      status: "ok",
      code: "let x = 1",
    });
    pg.seed({
      snapshot: 1,
      output: "run",
      language: "toy",
      items,
      status: "ok",
      code: "let x = 1",
    });
    await settle();
    pg.update({ args: { run: 3 } });
    await pg.run("run");
    expect(pg.state.stale).toEqual([]);
    // A Reset shows the page's result again, which is of other parameters by now.
    pg.reset();
    expect(pg.output("run").items).toEqual(items);
    expect(pg.state.stale).toEqual(["run"]);
  });

  it("sends what the reader set of an output's parameters over the page's, one by one, and weighs a result by both (D255)", async () => {
    const depth = { id: "depth", title: "Depth", type: "integer", default: 5, maximum: 9 };
    const trace = { id: "trace", title: "Trace", type: "boolean", default: false };
    const m = manifest({
      outputs: [
        { id: "run", title: "Output", triggers: ["run"], params: [depth, trace] },
        // Another default, so another parameter than the one of Output.
        { id: "lines", title: "Lines", triggers: ["change"], params: [{ ...depth, default: 4 }] },
      ] as OutputDecl[],
    });
    vi.useFakeTimers();
    const args = { run: { depth: 2, more: "x" } };
    const { pg, engine } = rig({ live: "all", inputs: ["options"], args }, m);
    const sent = () =>
      engine.produced.splice(0).map((p) => [p.output, (p as { args?: unknown }).args]);
    const pause = () => vi.advanceTimersByTimeAsync(500);
    await pg.activate();
    await pause();
    expect(sent()).toEqual([["lines", undefined]]);
    const fields = await pg.feature("input");
    const values = () => pg.snapshot.input["run"]?.params;
    expect(values()).toEqual({ depth: 2, trace: false });
    await pg.run("run");
    // What the default says already is nothing new: the result stands, and nothing is produced again.
    fields.set("run", { params: { trace: false } });
    fields.set("lines", { params: { depth: 4 } });
    expect(pg.state.stale).toEqual([]);
    // Nor is a value that the parameter does not take.
    fields.set("run", { params: { depth: 10 } });
    expect(values()).toEqual({ depth: 2, trace: false });
    fields.set("run", { params: { trace: true } });
    fields.set("lines", { params: { depth: 6 } });
    expect([...pg.state.stale].sort()).toEqual(["lines", "run"]);
    await pause();
    // The parameter that the reader left alone follows the page.
    pg.update({ args: { run: { depth: 3 } } });
    expect(values()).toEqual({ depth: 3, trace: true });
    await pg.run("run");
    await pg.run("run", { args: { depth: 1 } });
    expect(sent()).toEqual([
      ["run", { depth: 2, more: "x" }],
      ["lines", { depth: 6 }],
      ["run", { depth: 3, trace: true }],
      ["run", { depth: 1, trace: true }],
    ]);
    // The reader's are kept as their options are, and the page's never.
    expect(fields.carried()).toEqual({
      run: { params: { trace: true } },
      lines: { params: { depth: 6 } },
    });
    fields.take({ run: { params: { depth: 7, trace: "yes", gone: 1 } } });
    expect(values()).toEqual({ depth: 7, trace: false });
    // Where the page shows no such field, a run is the page's alone.
    pg.update({ inputs: ["stdin"] });
    await pg.run("run");
    expect(sent()).toContainEqual(["run", { depth: 3 }]);
  });

  it("begins an option with the value that the page's `args` name, under the reader's and a call's (D264)", async () => {
    const option = (id: string, ...values: string[]) => ({
      id,
      title: id,
      values: values.map((value) => ({ id: value, title: value })),
    });
    const options = [option("dialect", "american", "british"), option("form", "tree", "table")];
    const m = manifest({
      outputs: [
        { id: "run", title: "Output", triggers: ["run"], options },
        { id: "lines", title: "Lines", triggers: ["change"], options },
      ] as OutputDecl[],
    });
    const args = { run: { dialect: "british", form: "gone", n: 1 } };
    const { pg, engine } = rig({ args }, m);
    const sent = () =>
      engine.produced.splice(0).map((p) => {
        const { options: chosen, args: own } = p as { options?: unknown; args?: unknown };
        return [chosen, own];
      });
    // A value that the option does not have is none, and no option's value is a parameter too.
    await pg.run("run");
    await pg.run("run", { args: { n: 2 }, options: { form: "table" } });
    expect(sent()).toEqual([
      [{ dialect: "british" }, { n: 1 }],
      [{ dialect: "british", form: "table" }, { n: 2 }],
    ]);
    // The default said anew is nothing new.
    pg.update({ args: { run: { ...args.run, form: "tree" } } });
    expect(pg.state.stale).toEqual([]);

    pg.update({ inputs: true });
    const fields = await pg.feature("input");
    const shown = () => pg.snapshot.input["run"]?.options;
    expect(shown()).toEqual({ dialect: "british", form: "tree" });
    // As the fields give them: all that they show, of which the reader chose one.
    fields.set("run", { options: { dialect: "british", form: "table" } });
    expect(fields.carried()).toEqual({ run: { options: { form: "table" } } });
    pg.update({ args: { run: { dialect: "american", form: "tree" } } });
    expect(pg.state.stale).toEqual(["run"]);
    expect(shown()).toEqual({ dialect: "american", form: "table" });
    await pg.run("run");
    expect(sent()).toEqual([[{ dialect: "american", form: "table" }, undefined]]);
    // The page's own value of what the reader chose changes nothing that a run is sent.
    pg.update({ args: { run: { dialect: "american", form: "table" } } });
    expect(pg.state.stale).toEqual([]);
  });

  it("tells a language server that reads them what the outputs are set to, and again when that changes (D265)", async () => {
    const dialect = {
      id: "dialect",
      title: "Dialect",
      values: ["american", "british"].map((id) => ({ id, title: id })),
    };
    const outputs = [
      {
        ...{ id: "run", title: "Output", triggers: ["run"], options: [dialect] },
        params: [{ id: "n", title: "N", type: "integer", default: 3 }],
      },
      { id: "plain", title: "Plain", triggers: ["run"] },
    ] as OutputDecl[];
    const args = { run: { dialect: "british" } };
    const begin = async (readsSettings: boolean) => {
      const { pg, engine } = rig({ args, inputs: true }, manifest({ outputs, readsSettings }));
      const fields = await pg.feature("input");
      await pg.activate();
      await settle();
      const told = () =>
        engine.sent
          .splice(0)
          .map((text) => JSON.parse(text) as { method: string; params: { settings?: unknown } })
          .filter(({ method }) => method !== "initialize" && method !== "initialized")
          .map(({ method, params }) => [method, params.settings]);
      return { pg, fields, told };
    };
    const { pg, fields, told } = await begin(true);
    const run = (options: object, n = 3) => ({ run: { options, args: { n } } });
    const context = "playground/documentContext";
    expect(told()).toEqual([
      [context, run({ dialect: "british" })],
      ["textDocument/didOpen", undefined],
    ]);
    // The reader's choice goes above the page's, and the text is told again, so that the server checks it.
    fields.set("run", { options: { dialect: "american" }, params: { n: 4 } });
    await settle();
    expect(told()).toEqual([
      [context, run({ dialect: "american" }, 4)],
      ["textDocument/didChange", undefined],
    ]);
    // What is set as it was is nothing new.
    fields.set("run", { options: { dialect: "american" }, params: { n: 4 } });
    pg.update({ args: { run: { dialect: "american" } } });
    await settle();
    expect(told()).toEqual([]);
    // Several changes in one update are one text to check.
    pg.update({ args: { run: { n: 5 } }, inputs: false, setup: "setup", code: "new" });
    await settle();
    expect(told()).toEqual([
      [context, run({ dialect: "american" }, 5)],
      ["textDocument/didChange", undefined],
    ]);

    const plain = await begin(false);
    expect(plain.told()).toEqual([["textDocument/didOpen", undefined]]);
    plain.fields.set("run", { options: { dialect: "american" } });
    await settle();
    expect(plain.told()).toEqual([]);
  });

  it("asks once for what several outputs take alike (D255)", async () => {
    const mode = (first: string) => ({
      id: "mode",
      title: "Mode",
      values: ["fast", "slow"].map((id) => ({ id, title: id })),
      default: first,
    });
    const limit = { id: "limit", title: "Limit", type: "integer", default: 60 };
    const like = { takes: ["stdin", "argv"], options: [mode("fast")], params: [limit] };
    const m = manifest({
      outputs: [
        { id: "run", title: "Output", triggers: ["run"], ...like },
        { id: "registers", title: "Registers", triggers: ["run"], ...like },
        // The same program, made in another way: its option begins elsewhere.
        { id: "listing", title: "Listing", triggers: ["run"], options: [mode("slow")] },
      ] as OutputDecl[],
    });
    const { pg } = rig({ inputs: true }, m);
    await pg.activate();
    const fields = await pg.feature("input");
    const all = () => pg.snapshot.input;
    const given = { stdin: "3 4", options: { mode: "slow" }, params: { limit: 5 } };
    fields.set("registers", { ...given, argv: "-v" });
    expect(all()["run"]).toMatchObject({ ...given, argv: "-v" });
    expect(all()["listing"]).toMatchObject({ stdin: "", options: {} });
    fields.set("listing", { options: { mode: "fast" } });
    expect(all()["run"]?.options).toEqual({ mode: "slow" });
    // Kept once, and of a program that an older version kept the first that says it.
    const kept = { run: given, listing: { options: { mode: "fast" } } };
    expect(fields.carried()).toEqual(kept);
    fields.take({ run: { stdin: "5" }, registers: { stdin: "6", params: { limit: 7 } } });
    expect(all()["registers"]).toMatchObject({ stdin: "5", params: { limit: 7 }, options: {} });
    expect(all()["run"]).toMatchObject({ stdin: "5", params: { limit: 7 } });
    fields.set("run", { stdin: undefined });
    expect(all()["registers"]?.stdin).toBe("");
  });

  it("gives the session the page's locale (D81)", async () => {
    const initializes = (engine: FakeEngine) =>
      engine.sent
        .map((text) => JSON.parse(text) as { method?: string; params?: { locale?: string } })
        .filter((m) => m.method === "initialize");
    // A run's initialize is the kernel's own; Activate's is the language server's session's.
    for (const start of ["run", "activate"] as const) {
      const german = rig({ locale: "de" });
      await german.pg[start]();
      expect(initializes(german.engine)).toHaveLength(1);
      expect(initializes(german.engine)[0]?.params?.locale, start).toBe("de");
      const none = rig();
      await none.pg[start]();
      expect(initializes(none.engine)[0]?.params, start).not.toHaveProperty("locale");
    }
  });

  it("keeps the whole run to its ceiling, and says which step", async () => {
    const { pg, engine } = rig({ runTimeoutMs: 20 });
    engine.handler = (_p, _e, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new DOMException("", "AbortError")));
      });
    const result = await pg.run("run");
    expect(result.outputs["run"]).toMatchObject({
      status: "timeout",
      error: { code: "timeout", step: "the whole run", ms: 20 },
    });
  });

  it("reports an engine timeout with its step, and a failure with its code", async () => {
    const { pg, engine } = rig();
    engine.handler = async () => {
      throw new Timeout("compile took longer than 5000 ms", "compile", 5000);
    };
    expect((await pg.run("run")).outputs["run"]).toMatchObject({
      status: "timeout",
      error: { code: "timeout", step: "compile", ms: 5000 },
    });
    // The worker's own error answer is its words, the one message a reader is shown (D226).
    engine.handler = async () => {
      throw new RpcError(ErrorCodes.InternalError, "boom");
    };
    expect((await pg.run("run")).outputs["run"]).toMatchObject({
      status: "failed",
      error: { code: "worker-failed", message: "boom" },
    });
    // An error with no code is nobody's words: the general sentence, and the text on the console.
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    engine.handler = async () => {
      throw new Error("cannot read properties of undefined");
    };
    const { outputs } = await pg.run("run");
    expect(outputs["run"]).toMatchObject({ status: "failed", error: { code: "protocol" } });
    expect(failureText(outputs["run"] as never, createTranslator("en"))).toBe("Could not run.");
    expect(said.mock.calls).toEqual([["cannot read properties of undefined"]]);
    said.mockRestore();
    expect(pg.state.running).toEqual([]);
  });

  it("fails a run with the engine's error when the engine cannot start", async () => {
    const { pg, engine } = rig();
    engine.activateError = new PlaygroundError("network", "x.wasm: HTTP 404", { url: "u" });
    const result = await pg.run("run");
    expect(result.outputs["run"]).toMatchObject({ status: "failed", error: { code: "network" } });
    expect(pg.state).toMatchObject({ engine: "failed", error: { code: "network" } });
  });

  it("lets a later run of an output take its place: the earlier resolves cancelled", async () => {
    const { pg, engine } = rig();
    let first = true;
    engine.handler = (p, _e, signal) => {
      if (first) {
        first = false;
        return new Promise((_r, reject) =>
          signal?.addEventListener("abort", () => reject(new DOMException("", "AbortError"))),
        );
      }
      return Promise.resolve({ status: "ok", items: [{ kind: "text/plain", data: p.output }] });
    };
    const one = pg.run("run");
    await settle();
    const two = pg.run("run");
    expect((await one).outputs["run"]?.status).toBe("cancelled");
    expect((await two).outputs["run"]?.status).toBe("ok");
    expect(pg.output("run").items).toEqual([{ kind: "text/plain", data: "run" }]);
  });

  it("stops a run the reader waits for no more, and only gives up one the code left behind (D180)", async () => {
    const { pg, engine } = rig();
    const why: string[] = [];
    engine.handler = (_p, _e, signal) =>
      new Promise((_r, reject) =>
        signal?.addEventListener("abort", () => {
          const { reason } = signal;
          why.push(reason instanceof PlaygroundError ? reason.code : reason.message);
          reject(new DOMException("", "AbortError"));
        }),
      );
    for (const options of [{}, {}, { by: reader }]) {
      void pg.run("run", options);
      await settle();
    }
    pg.stop();
    const ended = pg.run("run");
    await settle();
    ended.cancel();
    expect((await ended).outputs["run"]?.status).toBe("cancelled");
    expect(why).toEqual(["superseded", "cancelled", "cancelled", "cancelled"]);
  });

  it("says of a run that follows a control of the page that it does, and that it is quiet for a second (D274)", async () => {
    vi.useFakeTimers();
    const { pg, engine } = rig();
    engine.handler = (_p, _e, signal) =>
      new Promise((_r, reject) =>
        signal?.addEventListener("abort", () => reject(new DOMException("", "AbortError"))),
      );
    const now = () => pg.snapshot.progress["run"];
    void pg.run("run", { live: true });
    await vi.advanceTimersByTimeAsync(900);
    expect(now()).toMatchObject({ by: "site", live: true, quiet: true });
    // The control's next step is another run, with a second of its own.
    void pg.run("run", { live: true });
    await vi.advanceTimersByTimeAsync(900);
    expect(now()).toMatchObject({ quiet: true });
    await vi.advanceTimersByTimeAsync(200);
    expect(now()).toMatchObject({ live: true });
    expect(now()).not.toHaveProperty("quiet");
    // A press is no such run.
    void pg.run("run", { by: reader });
    await vi.advanceTimersByTimeAsync(0);
    expect(now()).not.toHaveProperty("live");
    expect(now()).not.toHaveProperty("quiet");
    pg.stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(now()).toBeUndefined();
  });

  it("tells once what a turn brings, before the run is over, and releases what it replaced (D133)", async () => {
    const { pg, engine } = rig();
    const cell = (ref: string): Item => ({
      id: "x",
      op: "replace",
      kind: "text/plain",
      data: ref,
      ref,
    });
    const line = (data: string): Item => ({ kind: "text/plain", data });
    engine.handler = async (_p, emit) => {
      emit([cell("r1")]);
      emit([cell("r2")]);
      emit([line("a")]);
      await settle();
      emit([cell("r3")]);
      emit([line("b")]);
      return { status: "ok" };
    };
    const told: unknown[] = [];
    pg.addEventListener("playground-items", (e) =>
      told.push([e.detail.final, ...e.detail.items.map((i) => i.data)]),
    );
    await pg.run("run").then(() => told.push("over"));
    expect(told).toEqual([
      [false],
      [false, "r2", "a"],
      [false, "r3", "a", "b"],
      [true, "r3", "a", "b"],
      "over",
    ]);
    const released = engine.sent.filter((m) => m.includes("playground/release"));
    expect(released.map((m) => JSON.parse(m).params.refs)).toEqual([["r1"], ["r2"]]);
  });

  it("stop() ends a run and says so in a final event, and keeps the engine; release() gives it up", async () => {
    const { pg, engine } = rig();
    engine.handler = (_p, _e, signal) =>
      new Promise((_r, reject) =>
        signal?.addEventListener("abort", () => reject(new DOMException("", "AbortError"))),
      );
    const finals: string[] = [];
    pg.addEventListener("playground-items", (e) => {
      if (e.detail.final) finals.push(e.detail.status);
    });
    const done = pg.run("run");
    await settle();
    expect(pg.state.running).toEqual(["run"]);
    // A listener's event names no output: nothing would stop, so it is refused.
    expect(() => pg.stop(new Event("click") as never)).toThrow(TypeError);
    pg.stop();
    expect((await done).outputs["run"]?.status).toBe("cancelled");
    expect(finals).toEqual(["cancelled"]);
    expect(pg.state.engine).toBe("ready");
    pg.release();
    expect(pg.state.engine).toBe("idle");
  });

  it("a run whose engine was closed under it was stopped, and has no error", async () => {
    const { pg, engine } = rig();
    engine.handler = () =>
      Promise.reject(new PlaygroundError("cancelled", "the connection closed"));
    const { outputs } = await pg.run("run");
    expect([outputs["run"]?.status, outputs["run"]?.error]).toEqual(["cancelled", undefined]);
  });

  it("starts the engine only for activate(), a run, or an action", async () => {
    const { pg, engine } = rig();
    await pg.ready;
    pg.output("run");
    expect(engine.activations).toHaveLength(0);
    await pg.activate();
    expect(engine.activations).toHaveLength(1);
    expect(pg.state).toMatchObject({ engine: "ready", server: "ready" });
  });

  it("tells a headless server its document, and again when the code changes", async () => {
    const { pg, engine } = rig({ setup: "S" });
    await pg.activate();
    await settle();
    const sent = () => engine.sent.map((s) => JSON.parse(s) as { method: string; params: never });
    const opened = sent().filter((m) => m.method === "textDocument/didOpen");
    expect(opened[0]).toMatchObject({
      method: "textDocument/didOpen",
      params: { textDocument: { text: "S\nlet x = 1" } },
    });
    pg.code = "let y = 2";
    await pg.run("run");
    const last = sent().at(-1);
    expect(last).toMatchObject({
      method: "textDocument/didChange",
      params: { contentChanges: [{ text: "S\nlet y = 2" }] },
    });
  });
});

describe("the model: the editor ladder (D114)", () => {
  const sent = (engine: FakeEngine) =>
    engine.sent.map(
      (text) => JSON.parse(text) as { method?: string; params?: Record<string, unknown> },
    );

  it("runs below `full` with the host's initialize and the document, and no session", async () => {
    for (const editor of ["basic", "none"] as const) {
      const { pg, engine } = rig({ editor });
      const result = await pg.run("run");
      expect(result.outputs["run"]?.status).toBe("ok");
      const messages = sent(engine);
      const initialize = messages.filter((m) => m.method === "initialize");
      expect(initialize).toHaveLength(1);
      // The host's own words only: no feature of the session is asked for.
      expect(initialize[0]?.params?.["capabilities"]).not.toHaveProperty("textDocument");
      expect(messages.filter((m) => m.method === "textDocument/didOpen")).toHaveLength(1);
      expect(pg.state.server).toBe("none");
      expect(pg.snapshot.capabilities.hover).toBe(false);
      expect(await (await pg.feature("lsp")).hover(0)).toBeNull();
      pg.code = "let y = 2";
      await pg.run("run");
      expect(sent(engine).at(-1)).toMatchObject({
        method: "textDocument/didChange",
        params: { contentChanges: [{ text: "let y = 2" }] },
      });
      // One initialize for the engine, however many runs.
      expect(sent(engine).filter((m) => m.method === "initialize")).toHaveLength(1);
    }
  });

  it("implies read-only with no editor, and refuses format and rename there", async () => {
    const { pg } = rig({ editor: "none" });
    await pg.ready;
    expect(await (await pg.feature("lsp")).format()).toBe(false);
    expect(await (await pg.feature("lsp")).rename(0, "x")).toBe(0);
    expect(
      await (await pg.feature("lsp")).applyCodeAction({
        title: "t",
        kind: "quickfix",
        code: pg.code,
        changes: [],
      } as never),
    ).toBe(false);
  });

  it("makes the code editable with edit(): clears read-only and raises the none rung to the one asked", async () => {
    const { pg } = rig({ editor: "none" });
    await pg.ready;
    expect(pg.readOnly).toBe(true);
    pg.edit({ editor: "basic" });
    expect(pg.readOnly).toBe(false);
    expect(await (await pg.feature("lsp")).format()).toBe(false);
    const full = rig({ readOnly: true });
    expect(full.pg.readOnly).toBe(true);
    full.pg.edit();
    expect(full.pg.readOnly).toBe(false);
  });

  it("says its rung in the snapshot: select() hears basic become plain, and no rung reads full (D114)", async () => {
    const { pg } = rig({ editor: "basic" });
    await pg.ready;
    const rung = pg.select((s) => s.editorRung);
    const heard: string[] = [];
    rung.subscribe(() => heard.push(rung.get()));
    pg.update({ editor: "plain" });
    await settle();
    expect([heard, pg.editorRung]).toEqual([["plain"], "plain"]);
    pg.update({ editor: undefined });
    await settle();
    expect([heard, pg.snapshot.editorRung, pg.editorRung]).toEqual([
      ["plain", "full"],
      "full",
      "full",
    ]);
  });

  it("lowers the rung live: the session closes, the document goes on as the page's own", async () => {
    const { pg, engine } = rig();
    await pg.activate();
    await pg.run("run");
    expect(pg.state.server).toBe("ready");
    pg.update({ editor: "basic" });
    expect(pg.state.server).toBe("none");
    expect(sent(engine).filter((m) => m.method === "textDocument/didClose")).toHaveLength(1);
    pg.code = "let z = 3";
    await pg.run("run");
    expect(sent(engine).at(-1)?.method).toBe("textDocument/didOpen");
    // And back up: the session opens the document again.
    pg.update({ editor: "full" });
    await pg.run("run");
    expect(pg.state.server).toBe("ready");
  });
});

describe("the model: stale, live and the table of what runs when", () => {
  it("marks an output stale when the document changes, and only a live snapshot acts", async () => {
    const { pg, engine } = rig();
    const detail = { current: undefined as never as Parameters<PlaygroundModel["isCurrent"]>[0] };
    pg.addEventListener("playground-items", (e) => {
      if (e.detail.final) detail.current = e.detail;
    });
    await pg.run("run");
    expect(pg.isCurrent(detail.current)).toBe(true);
    expect(pg.state.stale).toEqual([]);
    pg.code = "let x = 2";
    expect(pg.isStale(detail.current as object as never)).toBe(true);
    expect(pg.isCurrent(detail.current)).toBe(false);
    expect(pg.state.stale).toEqual(["run"]);
    await expect(pg.act({ output: "run", item: "i1", action: "go" })).rejects.toMatchObject({
      output: "run",
    });
    expect(engine.actions).toHaveLength(0);
    await pg.run("run");
    expect(pg.state.stale).toEqual([]);
    const result = await pg.act({
      output: "run",
      item: "i1",
      action: "go",
      args: { n: 1 },
      by: reader,
    });
    expect(result.run).toMatchObject({
      by: "reader",
      trigger: "demand",
      action: { id: "go", item: "i1" },
    });
    expect(engine.actions[0]).toMatchObject({
      output: "run",
      item: "i1",
      action: "go",
      args: { n: 1 },
    });
  });

  it("counts a changed hidden part as a change", async () => {
    const { pg } = rig({ prelude: "p" });
    await pg.run("run");
    pg.update({ prelude: "q" });
    expect(pg.state.stale).toEqual(["run"]);
  });

  it("never lets a stored or seeded snapshot act, and maps and drops by the manifest", async () => {
    const m = manifest({
      outputs: [{ id: "run", title: "Output", triggers: ["run"], replaces: ["old"] }],
      retired: ["gone"],
    } as never);
    const { pg, engine } = rig({}, m);
    const snap = (output: string, text: string) => ({
      snapshot: 1 as const,
      output,
      language: "toy",
      items: [{ kind: "text/plain", data: text } as Item],
      status: "ok" as const,
      code: "let x = 1",
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    pg.seed([snap("old", "from old"), snap("gone", "x"), snap("missing", "y"), snap("run", "z")]);
    await pg.ready;
    await settle();
    // What it does not take is told, but for a name the package retired: an old store holds such (D229).
    expect(warn.mock.calls).toEqual([
      [
        'seed(): did not take the snapshot of the output "missing": output: the package Toy has no output of this name',
      ],
    ]);
    warn.mockClear();
    const broken = { ...snap("run", "z"), snapshot: 2 } as never;
    const partly = { ...snap("run", "z"), items: [...snap("run", "z").items, { kind: "?" }] };
    pg.seed([broken, partly as never]);
    await settle();
    expect(warn.mock.calls).toEqual([
      [
        expect.stringMatching(
          /^seed\(\): did not take the snapshot of the output "run": snapshot: /,
        ),
      ],
      [expect.stringMatching(/^seed\(\): left out items of the output "run": items\[1\]: /)],
    ]);
    warn.mockRestore();
    // `old` was seeded first and `run` replaced it: both are the output `run`.
    expect(pg.output("run").items).toEqual([{ kind: "text/plain", data: "z" }]);
    expect(pg.output("gone").status).toBe("idle");
    expect(pg.output("missing").items).toEqual([]);
    expect(pg.isCurrent(pg.output("run"))).toBe(false);
    await expect(pg.act({ output: "run", item: "i", action: "a" })).rejects.toBeInstanceOf(
      PlaygroundError,
    );
    expect(engine.actions).toHaveLength(0);
    // The same code: not stale. Other code: stale.
    expect(pg.state.stale).toEqual([]);
    pg.code = "other";
    expect(pg.state.stale).toEqual(["run"]);
  });

  it("takes back what a call of `seed` gave, but what a run or a later call has replaced (D225)", async () => {
    const { pg } = rig();
    const snap = (output: string, text: string) => ({
      snapshot: 1 as const,
      output,
      language: "toy",
      items: [{ kind: "text/plain", data: text } as Item],
      status: "ok" as const,
    });
    // Before the package is there: nothing of it comes.
    pg.seed(snap("run", "never"))();
    await pg.ready;
    await settle();
    expect(pg.output("run").status).toBe("idle");
    const first = pg.seed([snap("run", "a"), snap("lines", "a")]);
    await settle();
    const second = pg.seed(snap("lines", "b"));
    await settle();
    first();
    expect(pg.output("run")).toMatchObject({ status: "idle", items: [] });
    expect(pg.output("lines").items).toEqual([{ kind: "text/plain", data: "b" }]);
    const again = pg.seed(snap("run", "c"));
    await settle();
    await pg.run("run");
    const { items } = pg.output("run");
    again();
    expect(pg.output("run")).toMatchObject({ status: "ok", items });
    second();
    expect(pg.output("lines").items).toEqual([]);
  });

  it("shows a result that was taken back neither under a failed run nor after Reset (D225, D229)", async () => {
    const { pg, engine } = rig();
    await pg.ready;
    const items: Item[] = [{ kind: "text/plain", data: "the page's" }];
    const built = { snapshot: 1, output: "run", language: "toy", status: "ok", items } as const;
    const takeBack = pg.seed({ ...built, code: "let x = 1" });
    await settle();
    engine.handler = async () => {
      throw new PlaygroundError("network", "offline");
    };
    await pg.run("run");
    expect(pg.output("run")).toMatchObject({ status: "failed", earlier: true, items });
    takeBack();
    const { earlier, ...left } = pg.output("run");
    expect(left).toMatchObject({ status: "failed", error: { message: "offline" }, items: [] });
    expect(earlier).toBeUndefined();
    await pg.reset();
    expect(pg.output("run")).toMatchObject({ status: "idle", items: [] });
  });

  it("takes a new text of the page with `update({ code })`, which Reset brings back (D225)", async () => {
    const { pg } = rig();
    await pg.ready;
    pg.code = "the site's";
    await pg.reset();
    expect(pg.code).toBe("let x = 1");
    pg.update({ code: "let y\r\n" });
    expect(pg.code).toBe("let y\n");
    pg.code = "the site's";
    await pg.reset();
    expect([pg.code, pg.provenance]).toEqual(["let y\n", "site"]);
    // A stranger's text, written into the page: foreign, and never what Reset makes the site's.
    pg.loadText("theirs", { provenance: "foreign" });
    pg.code = "let y\n";
    pg.update({ code: "theirs" });
    expect([pg.code, pg.provenance]).toEqual(["theirs", "foreign"]);
    await pg.reset();
    expect([pg.code, pg.provenance]).toEqual(["let y\n", "site"]);
    // Nor the stranger's text as the reader has edited it, which nothing has replaced yet.
    pg.loadText("theirs", { provenance: "foreign" });
    pg.applyChanges([{ from: 6, to: 6, insert: " too" }], { provenance: "reader" });
    pg.update({ code: pg.code });
    expect([pg.code, pg.provenance]).toEqual(["theirs too", "foreign"]);
    await pg.reset();
    expect([pg.code, pg.provenance]).toEqual(["let y\n", "site"]);
  });

  it("compares the document hash when a snapshot has one", async () => {
    const { pg } = rig({ prelude: "p" });
    await pg.ready;
    const first = (await pg.run("run")).outputs["run"];
    expect(first).toBeDefined();
    pg.seed({ ...(first as object), documentHash: "other" } as never);
    await settle();
    expect(pg.state.stale).toEqual(["run"]);
  });

  it("produces a followed change output once the engine is ready, and again after the reader's edit", async () => {
    vi.useFakeTimers();
    const { pg, engine } = rig();
    await vi.advanceTimersByTimeAsync(0);
    pg.showing("lines");
    await pg.activate();
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.produced.map((p) => `${p.output}:${p.trigger}`)).toEqual(["lines:change"]);
    // The site's write produces nothing.
    pg.code = "let x = 5";
    await vi.advanceTimersByTimeAsync(1000);
    expect(engine.produced).toHaveLength(1);
    // The reader's edit does, 500 ms later, as `auto`.
    const by: string[] = [];
    pg.addEventListener("playground-items", (e) => by.push(e.detail.run.by));
    pg.applyChanges([{ from: 0, to: 0, insert: "x" }], { provenance: "reader" });
    await vi.advanceTimersByTimeAsync(499);
    expect(engine.produced).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(10);
    // Without an editor a reader's edit is a local change by the model's own: it reaches live outputs only via the editor.
    expect(by).toEqual([]);
  });

  it.each([
    ["the site's ceiling", { runTimeoutMs: 20 }, undefined],
    ["its own limit", {}, new Timeout("the run took longer than 1000 ms", "the run", 1000)],
    ["the bound of its output", {}, new PlaygroundError("output-too-long", "too much")],
  ])(
    "starts a live output again by itself, but not on the text whose run %s ended (D180)",
    async (_end, options, error) => {
      const { pg, engine } = rig({ live: ["lines"], ...options });
      let host!: FeatureHost;
      pg.use({ name: "acme.out", install: (given) => (host = given) });
      engine.handler = (_p, _emit, signal) =>
        new Promise((_resolve, reject) => {
          if (error) reject(error);
          signal?.addEventListener("abort", () => reject(new DOMException("", "AbortError")));
        });
      await pg.run("lines");
      // Nor does a result that the site or another reader gave since then lift the mark, or that it is taken back.
      const back = pg.seed({
        snapshot: 1,
        output: "lines",
        language: "toy",
        status: "ok",
        items: [],
        code: "y",
      });
      await settle();
      back();
      // The restart took what the run came from, a session's memory say: the output is due.
      host.outputs.invalidate(["lines"]);
      pg.showing("lines");
      await settle();
      expect(engine.produced).toHaveLength(1);
      // A text that was changed and put back is the same one.
      pg.code = "let x = 2";
      pg.code = "let x = 1";
      pg.showing("lines");
      await settle();
      expect(engine.produced).toHaveLength(1);
      // A run of that text that ends by itself lifts the mark.
      engine.handler = async () => ({ status: "ok", items: [] });
      await pg.run("lines");
      host.outputs.invalidate(["lines"]);
      pg.showing("lines");
      await settle();
      expect(engine.produced).toHaveLength(3);
    },
  );

  it("shows a change run's items in place of the last run's or the seeded ones, from its first, streamed or answered (D177)", async () => {
    const { pg, engine } = rig();
    const print = (text: string): Item => ({
      kind: "text/x-ansi",
      data: { stream: "stdout", text },
    });
    const shown: string[] = [];
    pg.addEventListener("playground-items", () => {
      const { items } = pg.output("lines");
      shown.push(items.map((i) => (i.data as { text: string }).text).join("|"));
    });
    const prints = (run: string) => {
      engine.handler = async (_p, emit) => {
        // Nothing to show yet: what is shown stays.
        emit([{ kind: "text/plain", id: "none", op: "clear", data: null }]);
        // One event tells what a turn brings.
        await settle();
        emit([print(`${run}1 `)]);
        await settle();
        emit([print(`${run}2 `)]);
        // The answer's items follow the streamed ones, one text with them.
        return { status: "ok", items: [print(`${run}3 `), print("end")] };
      };
    };
    pg.seed({
      snapshot: 1,
      output: "lines",
      language: "toy",
      items: [print("stored")],
      status: "ok",
      code: "let x = 1",
    });
    prints("old");
    await pg.run("lines");
    // What a run showed is its own: the seeded items, which act for nobody, are gone.
    expect(pg.isCurrent("lines")).toBe(true);
    prints("new");
    await pg.run("lines");
    expect(shown.splice(0)).toEqual([
      ...["stored", "old1 ", "old1 old2 ", "old1 old2 old3 end"],
      ...["old1 old2 old3 end", "new1 ", "new1 new2 ", "new1 new2 new3 end"],
    ]);
    // An answer alone, then one to a run that has nothing to show.
    engine.handler = async () => ({ status: "ok", items: [print("on"), print("ly")] });
    await pg.run("lines");
    engine.handler = async () => ({ status: "ok" });
    await pg.run("lines");
    expect(shown).toEqual(["new1 new2 new3 end", "only", "only", ""]);
  });

  it("says of a change run's items whose code gave them, from its first, and of none before (D115, D177)", async () => {
    const { pg, engine } = rig();
    const print = (text: string): Item => ({
      kind: "text/x-ansi",
      data: { stream: "stdout", text },
    });
    const shown: string[] = [];
    pg.addEventListener("playground-items", () => {
      const { items, foreign } = pg.output("lines");
      const text = items.map((i) => (i.data as { text: string }).text).join("|");
      shown.push(`${text}${foreign ? " (foreign)" : ""}`);
    });
    const runs = async (name: string) => {
      engine.handler = async (_p, emit) => {
        emit([print(`${name}1 `)]);
        await settle();
        return { status: "ok", items: [print(`${name}2`)] };
      };
      await pg.run("lines", { by: reader });
      return shown.splice(0);
    };
    const stopped = async () => {
      let asked = false;
      engine.handler = (_p, _emit, signal) => {
        asked = true;
        return new Promise((_, refuse) =>
          signal?.addEventListener("abort", () => refuse(signal.reason)),
        );
      };
      const run = pg.run("lines", { by: reader });
      await vi.waitFor(() => expect(asked).toBe(true));
      run.cancel();
      await run;
      expect(pg.output("lines").status).toBe("cancelled");
      return shown.splice(0);
    };
    expect(await runs("own")).toEqual(["", "own1 ", "own1 own2"]);
    pg.loadText("evil()", { provenance: "foreign" });
    expect(await stopped()).toEqual(["own1 own2", "own1 own2"]);
    expect(await runs("evil")).toEqual(["own1 own2", "evil1  (foreign)", "evil1 evil2 (foreign)"]);
    pg.code = "mine";
    expect(await stopped()).toEqual(["evil1 evil2 (foreign)", "evil1 evil2 (foreign)"]);
    expect(await runs("mine")).toEqual(["evil1 evil2 (foreign)", "mine1 ", "mine1 mine2"]);
  });

  it("keeps an earlier result, as that, until a run has one of its own, and shows the page's again after Reset (D229)", async () => {
    const { pg, engine } = rig();
    const text = (words: string): Item => ({ kind: "text/plain", data: words });
    const built = { snapshot: 1, output: "run", language: "toy", status: "ok" } as const;
    pg.seed({ ...built, items: [text("the page's")], code: "let x = 1" });
    // What the site puts back of the reader's is no result of the page's code.
    pg.seed({ ...built, items: [text("the reader's")], code: "let x = 2" });
    await pg.ready;
    const told: unknown[] = [];
    pg.addEventListener("playground-items", ({ detail }) => {
      const { items, earlier } = pg.output("run");
      told.push([detail.status, detail.items.length, items[0]?.data, earlier === true]);
    });
    pg.code = "let x = 3";
    engine.handler = async () => {
      throw new PlaygroundError("network", "offline");
    };
    const { outputs } = await pg.run("run");
    expect(outputs["run"]).toMatchObject({ status: "failed", items: [], code: "let x = 3" });
    expect(outputs["run"]).not.toHaveProperty("earlier");
    expect(told.splice(0)).toEqual([
      ["running", 0, "the reader's", true],
      ["failed", 0, "the reader's", true],
    ]);
    // Its text is that of what shows, so it is out of date, and its buttons do nothing.
    expect(pg.output("run")).toMatchObject({ code: "let x = 2", error: { message: "offline" } });
    expect([pg.state.stale, pg.isCurrent("run")]).toEqual([["run"], false]);
    // A run that ends with nothing has that as its result.
    engine.handler = async () => ({ status: "ok" });
    await pg.run("run");
    expect(told.splice(0)).toEqual([
      ["running", 0, "the reader's", true],
      ["ok", 0, undefined, false],
    ]);
    await pg.reset();
    expect(pg.output("run")).toMatchObject({ items: [text("the page's")], status: "ok" });
    expect(pg.state.stale).toEqual([]);
    await pg.undoReset();
    expect(pg.state.stale).toEqual(["run"]);
  });

  it("shows of a worker's change run what precompute stores: what it streamed, an answer too long for one message with it (D177)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "prints-"));
    const tests = join(import.meta.dirname, "..", "..", "tests", "packages", "degrade");
    await cp(join(tests, "degrade.tmLanguage.json"), join(dir, "prints.tmLanguage.json"));
    const lines = { id: "lines", title: "Lines", triggers: ["change"], kinds: ["text/x-ansi"] };
    await build({
      stdin: {
        contents: `import { serve } from "./index.ts";
          serve({
            name: "prints",
            outputs: [${JSON.stringify(lines)}],
            produce: {
              lines: ({ document, print }) => {
                const times = Number(document.text);
                print("stdout", "streamed ");
                const data = { stream: "stdout", text: "answered".repeat(times) };
                return { status: "ok", items: times ? [{ kind: "text/x-ansi", data }] : [] };
              },
            },
          });`,
        resolveDir: join(import.meta.dirname, "..", "worker"),
      },
      bundle: true,
      outfile: join(dir, "worker.js"),
    });
    const source = {
      ...{ id: "prints", name: "Prints", version: "1", aliases: [], extensions: [".prints"] },
      grammar: { scopeName: "source.degrade", path: "prints.tmLanguage.json" },
      workers: [
        {
          id: "main",
          serves: ["outputs"],
          variants: [{ runtime: "js", entry: "worker.js", files: ["worker.js"], policy: "wasm" }],
        },
      ],
      outputs: [lines],
      ...{ examples: [], license: "MIT OR Apache-2.0" },
    };
    await writeFile(join(dir, "source.json"), JSON.stringify(source));
    await assemble(dir, source as unknown as ManifestSource);
    await writeFile(
      join(dir, "index.json"),
      JSON.stringify({ packages: [{ id: "prints", aliases: [], path: "./" }] }),
    );
    const language = languageFrom(dir);
    fakes.registries.set(
      "prints",
      fakeRegistry(() => language),
    );
    const pg = createPlayground({ language: "prints", code: "", scope: "prints" });
    const site = new Precomputer({ playgrounds: dir });
    const long = MAX_MESSAGE_LENGTH / 8 + 1;
    for (const times of [1, long, 0]) {
      pg.loadText(String(times));
      await pg.run("lines");
      const shown = pg.output("lines").items;
      expect(shown.map((i) => (i.data as { text: string }).text.length)).toEqual([9 + 8 * times]);
      const [stored] = (await site.compute("prints", { code: String(times) })) ?? [];
      // Compared as text: a difference would print both.
      expect(JSON.stringify(stored?.items) === JSON.stringify(shown), String(times)).toBe(true);
    }
    await site.close();
    pg.dispose();
  }, 60_000);

  it("with live=all brings every change and demand output, and run outputs wait for Run", async () => {
    const { pg, engine } = rig({ live: "all" });
    await pg.activate();
    await settle();
    expect(engine.produced.map((p) => p.output).sort()).toEqual(["both", "lines", "tree"]);
    expect(engine.produced.find((p) => p.output === "both")?.trigger).toBe("demand");
    expect(pg.output("run").status).toBe("idle");
  });

  it("with live=none or shown and nothing followed, produces nothing", async () => {
    const { pg, engine } = rig({ live: "none" });
    await pg.activate();
    await settle();
    expect(engine.produced).toHaveLength(0);
  });

  it("with live=none runs no output that is shown after an edit, and gives an opened one what it asks for (D252)", async () => {
    vi.useFakeTimers();
    const { pg, engine } = rig({ live: "none" });
    await pg.activate();
    const { type } = await typist(pg);
    for (const id of ["lines", "tree", "both"]) pg.showing(id);
    await vi.advanceTimersByTimeAsync(0);
    const by = () => engine.produced.splice(0).map((p) => [p.output, p.trigger]);
    expect(by().sort()).toEqual([
      ["both", "demand"],
      ["tree", "demand"],
    ]);
    type("x");
    await vi.advanceTimersByTimeAsync(5000);
    expect(by()).toEqual([]);
    expect(pg.state.stale).toEqual(expect.arrayContaining(["both", "tree"]));
    // Another view of one of them asks for that one alone.
    pg.showing("tree");
    await vi.advanceTimersByTimeAsync(0);
    expect(by()).toEqual([["tree", "demand"]]);
    await pg.run("lines");
    expect(by().map(([output]) => output)).toEqual(["lines"]);
  });

  it("lets a demand output that `live` names stay and turn stale after the site's write, and refresh on request", async () => {
    const { pg, engine } = rig({ live: ["tree"] });
    await pg.activate();
    await settle();
    expect(engine.produced.map((p) => p.output)).toEqual(["tree"]);
    expect(pg.output("tree").items).toHaveLength(1);
    pg.code = "changed";
    await settle();
    expect(engine.produced).toHaveLength(1);
    expect(pg.state.stale).toEqual(["tree"]);
    expect(pg.output("tree").items).toHaveLength(1);
    await pg.run("tree");
    expect(pg.state.stale).toEqual([]);
  });

  it("asks an output that follows the cursor at each new place, whatever became of the run before (D229)", async () => {
    const goals = { id: "goals", title: "Goals", triggers: ["demand"], needs: "position" };
    const { pg, engine } = rig(
      {},
      manifest({ outputs: [{ ...goals, follow: "cursor" }] as OutputDecl[] }),
    );
    const at = (p: Produced) => (p.range as { start: { character: number } } | undefined)?.start;
    // A prover that takes its time: the test says when it answers.
    const answers: (() => void)[] = [];
    engine.handler = (p, _emit, signal) =>
      new Promise((resolve, reject) => {
        const items = [{ kind: "text/plain", data: `at ${at(p)?.character}` }];
        answers.push(() => resolve({ status: "ok", items }));
        signal?.addEventListener("abort", () => reject(new DOMException("", "AbortError")));
      });
    /** Waits until the prover has been asked `n` times. */
    const asked = (n: number) => vi.waitFor(() => expect(answers).toHaveLength(n));
    const shows = (data: string) =>
      vi.waitFor(() =>
        expect(pg.output("goals")).toMatchObject({ status: "ok", items: [{ data }] }),
      );
    void pg.run("goals");
    await asked(1);
    answers[0]?.();
    await shows("at undefined");
    const follow = await pg.feature("follow");
    follow.hold(1);
    await asked(2);
    answers[1]?.();
    await shows("at 1");
    // The cursor moves on while the answer is under way, and again after a run that gave nothing.
    follow.hold(2);
    await asked(3);
    follow.hold(3);
    await asked(4);
    follow.hold(4);
    await asked(5);
    answers[4]?.();
    await shows("at 4");
    expect(engine.produced.map((p) => at(p)?.character)).toEqual([undefined, 1, 2, 3, 4]);
    expect(pg.output("goals")).not.toHaveProperty("earlier");
  });
});

describe("the model: a run output that follows the reader's typing (D193)", () => {
  /** A playground the reader types into, its engine on, and what each run was asked for by. */
  async function typing(options: Partial<PlaygroundOptions> = {}, m?: Manifest) {
    vi.useFakeTimers();
    const r = rig({ live: ["run"], ...options }, m);
    await vi.advanceTimersByTimeAsync(0);
    const by: string[] = [];
    r.pg.addEventListener("playground-items", (e) => {
      if (e.detail.final) by.push(`${e.detail.run.by} ${e.detail.status}`);
    });
    return { ...r, by, ...(await typist(r.pg)) };
  }
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  it("runs again at the pause after the reader's first press, and never before it", async () => {
    const { pg, by, type } = await typing();
    // The site's own run is no press.
    await pg.run("run");
    type("1");
    expect(pg.state.due).toBeUndefined();
    await wait(5000);
    expect(by.splice(0)).toEqual(["site ok"]);
    await pg.run("run", { by: reader });
    type("2");
    expect(pg.state.due).toEqual(["run"]);
    await wait(499);
    type("3");
    await wait(499);
    expect(by).toEqual(["reader ok"]);
    await wait(1);
    expect(by.splice(0)).toEqual(["reader ok", "auto ok"]);
    expect(pg.output("run").code).toBe("let x = 1123");
    expect(pg.state).toMatchObject({ stale: [], running: [] });
    expect(pg.state.due).toBeUndefined();
    // The site's text waits for a press, Reset for the first one again; other outputs never follow.
    pg.code = "let y = 1";
    await wait(5000);
    pg.reset();
    type("4");
    await wait(5000);
    expect(by).toEqual([]);
  });

  it.each([
    ["live=all", { live: "all" as const }],
    ["live=shown", { live: "shown" as const }],
    ["a session, whose memory a run changes", { session: "s" }],
  ])("stays with the press under %s", async (_what, options) => {
    const m = manifest({
      outputs: [{ id: "run", title: "Output", triggers: ["run"], session: true, kinds: [] }],
    } as never);
    const { pg, by, type } = await typing(options, m);
    pg.showing("run");
    await pg.run("run", { by: reader });
    type("1");
    await wait(5000);
    expect(by).toEqual(["reader ok"]);
  });

  it("ends the run of the text that is gone, waits longer after a long one, and shows the last items meanwhile", async () => {
    const { pg, engine, by, type } = await typing();
    await pg.run("run", { by: reader });
    const ended: unknown[] = [];
    engine.handler = (_p, emit, signal) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          emit([{ kind: "text/plain", data: "slow" }]);
          resolve({ status: "ok", items: [] });
        }, 3000);
        signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          ended.push(signal.reason);
          reject(new DOMException("", "AbortError"));
        });
      });
    type("1");
    await wait(500);
    expect(pg.state.running).toEqual(["run"]);
    expect(pg.output("run").items).toEqual([{ kind: "text/plain", data: "run:run" }]);
    await wait(1000);
    type("2");
    await wait(0);
    expect(pg.state).toMatchObject({ running: [], due: ["run"] });
    // Given up after a second, so the next waits a second more than the usual pause.
    await wait(1499);
    expect(pg.state.running).toEqual([]);
    await wait(1);
    expect(pg.state.running).toEqual(["run"]);
    await wait(3000);
    expect(pg.output("run").items).toEqual([{ kind: "text/plain", data: "slow" }]);
    expect(by).toEqual(["reader ok", "auto cancelled", "auto ok"]);
    // The worker keeps its limit, as for every output that follows the code: no Stop, no restart (D180).
    expect(ended.map((reason) => (reason as Error).name)).toEqual(["AbortError"]);
    type("3");
    await wait(3499);
    expect(pg.state.running).toEqual([]);
  });

  it("runs once more after a press whose engine was still starting when the reader typed", async () => {
    const { pg, engine, by, type } = await typing();
    let start = () => {};
    const activate = engine.activate.bind(engine);
    engine.activate = async (roles) => {
      await new Promise<void>((done) => (start = done));
      await activate(roles);
    };
    let let_go = () => {};
    engine.handler = () =>
      new Promise((done) => (let_go = () => done({ status: "ok", items: [] })));
    const run = pg.run("run", { by: reader });
    await wait(0);
    type("1");
    start();
    await wait(1000);
    type("2");
    expect(pg.state.due).toEqual(["run"]);
    await wait(0);
    let_go();
    await run;
    await wait(5000);
    let_go();
    await wait(0);
    expect(by.at(-1)).toBe("auto ok");
    expect(pg.output("run").code).toBe("let x = 112");
  });

  it("is over with Stop, until the next edit", async () => {
    const { pg, by, type } = await typing();
    await pg.run("run", { by: reader });
    type("1");
    pg.stop();
    expect(pg.state.due).toBeUndefined();
    await wait(5000);
    expect(by.splice(0)).toEqual(["reader ok"]);
    type("2");
    await wait(500);
    expect(by).toEqual(["auto ok"]);
  });

  it("ends at the site's ceiling, and that text does not run again by itself", async () => {
    const { pg, engine, by, type } = await typing({ runTimeoutMs: 200 });
    await pg.run("run", { by: reader });
    engine.handler = (_p, _emit, signal) =>
      new Promise((_resolve, reject) =>
        signal?.addEventListener("abort", () => reject(new DOMException("", "AbortError"))),
      );
    type("1");
    await wait(5000);
    expect(by).toEqual(["reader ok", "auto timeout"]);
  });

  it("sends nothing to a remote the reader has not agreed to (D93)", async () => {
    const r = await typing();
    await r.pg.run("run", { by: reader });
    // The engine moved to the site's remote, which this reader was not asked about.
    r.engine.remote = { name: "run", host: "run.example.org" };
    r.engine.remoteWorkers = ["w"];
    r.engine.set({ kind: "idle" });
    r.engine.set({ kind: "ready", variant: 0 });
    r.type("1");
    await wait(5000);
    expect(r.by).toEqual(["reader ok"]);
    expect(r.engine.produced).toHaveLength(1);
  });
});

describe("the model: what an exercise's tests came to (D193)", () => {
  const VERDICTS = "application/vnd.playground.verdicts+json";
  const kinds = [VERDICTS];
  const checked = manifest({
    outputs: [
      { id: "run", title: "Output", triggers: ["run"], kinds: ["text/plain"] },
      { id: "check", title: "Tests", triggers: ["run"], kinds, tests: true },
      { id: "style", title: "Style", triggers: ["run"], kinds, tests: true },
    ],
  } as never);
  const verdicts = (...ok: boolean[]): Item => ({
    kind: VERDICTS,
    data: ok.map((o, i) => ({ name: `t${i}`, ok: o })),
  });
  const skipped: Item = { kind: VERDICTS, data: [{ name: "slow", ok: false, skipped: "slow" }] };

  it("is passed when every output that answers them says so, until an edit or other tests", async () => {
    const { pg, engine } = rig({ tests: "x is 1" }, checked);
    await pg.ready;
    const answers: Record<string, { status: string; items: Item[] }> = {
      run: { status: "ok", items: [] },
      check: { status: "ok", items: [verdicts(true, true), verdicts(true)] },
      style: { status: "ok", items: [verdicts(true)] },
    };
    engine.handler = async (p) => answers[p.output];
    const told: unknown[] = [];
    pg.addEventListener("playground-items", (e) => {
      if (e.detail.final) told.push([e.detail.output, e.detail.checks]);
    });
    const passed = () => pg.snapshot.states.includes("passed");
    // Run leaves the tests alone.
    await pg.run();
    expect(engine.produced.map((p) => p.output)).toEqual(["run"]);
    expect(pg.snapshot.checks).toBeUndefined();
    await pg.run("check");
    expect(pg.snapshot.checks).toBeUndefined();
    await pg.run("style");
    const all = { ok: true, passed: 4, total: 4 };
    expect(pg.snapshot.checks).toEqual(all);
    expect(passed()).toBe(true);
    expect(told).toEqual([
      ["run", undefined],
      ["check", undefined],
      ["style", all],
    ]);
    pg.code = "let x = 2";
    expect(pg.snapshot.checks).toBeUndefined();
    expect(passed()).toBe(false);
    await pg.run("style");
    for (const [what, status, items, counts] of [
      ["a test that failed", "ok", [verdicts(true, false)], { passed: 2, total: 3 }],
      ["one output without a verdict", "ok", [], { passed: 1, total: 1 }],
      ["a program that ended badly", "error", [verdicts(true, true)], { passed: 3, total: 3 }],
      ["one output whose tests are all skipped", "ok", [skipped], { passed: 1, total: 1 }],
    ] as const) {
      answers["check"] = { status, items: [...items] };
      await pg.run("check");
      expect(pg.snapshot.checks, what).toEqual({ ok: false, ...counts });
    }
    // A skipped test beside one that passed takes nothing away, and is not counted (D237).
    answers["check"] = { status: "ok", items: [verdicts(true), skipped] };
    await pg.run("check");
    expect(pg.snapshot.checks).toEqual({ ok: true, passed: 2, total: 2 });
    expect(passed()).toBe(true);
    // Other tests: what answered the old ones says nothing of them.
    pg.update({ tests: "x is 2" });
    expect(pg.snapshot.checks).toBeUndefined();
    expect(pg.state.stale).toEqual(expect.arrayContaining(["check", "style"]));
  });

  it("is no pass without a verdict, and unknown after a run that did not end by itself", async () => {
    const { pg, engine } = rig(
      { tests: "x is 1" },
      manifest({ outputs: [checked.outputs[0], checked.outputs[1]] } as never),
    );
    await pg.ready;
    engine.handler = async () => ({ status: "ok", items: [] });
    await pg.run("check");
    expect(pg.snapshot.checks).toEqual({ ok: false, passed: 0, total: 0 });
    engine.handler = async () => {
      throw new Timeout("the run took longer than 1000 ms", "the run", 1000);
    };
    await pg.run("check");
    expect(pg.snapshot.checks).toBeUndefined();
  });

  it("costs a page nothing whose package answers no tests, or that has none", async () => {
    const row = FEATURES.find((r) => r.name === "checks");
    const want = (m: Manifest, options: Partial<PlaygroundOptions>) =>
      row?.when.manifest?.(m, options as PlaygroundOptions);
    expect(want(checked, { tests: "t" })).toBe(true);
    expect(want(checked, {})).toBe(false);
    expect(want(manifest(), { tests: "t" })).toBe(false);
  });
});

describe("the model: code, events and subscription", () => {
  it("reads and writes code silently, and tells what the reader asked for from the site's calls", async () => {
    const { pg } = rig();
    const changes: unknown[] = [];
    pg.addEventListener("playground-change", (e) => changes.push(e.detail));
    pg.code = "abc";
    pg.applyChanges([{ from: 3, to: 3, insert: "d" }]);
    expect(pg.code).toBe("abcd");
    expect(changes).toEqual([]);
    pg.applyChanges([{ from: 0, to: 1, insert: "X" }], { provenance: "reader" });
    expect(pg.code).toBe("Xbcd");
    expect(changes).toEqual([
      { changes: [{ from: 0, to: 1, insert: "X" }], code: "Xbcd", by: "reader" },
    ]);
    // A Reset and its undo are told without an editor too.
    changes.length = 0;
    await pg.reset();
    const original = pg.code;
    await pg.undoReset();
    expect(changes).toMatchObject([
      { code: original, by: "site" },
      { code: "Xbcd", by: "site" },
    ]);
  });

  it("notifies subscribers of any change, and stops after unsubscribe", async () => {
    const { pg } = rig();
    let count = 0;
    const off = pg.subscribe(() => count++);
    await pg.ready;
    const after = count;
    expect(after).toBeGreaterThan(0);
    await pg.run("run");
    expect(count).toBeGreaterThan(after);
    off();
    const frozen = count;
    (await pg.feature("marks")).mark([{ from: 0, to: 1 }]);
    expect(count).toBe(frozen);
  });

  it("fires playground-state when the state changes, with the state", async () => {
    const { pg } = rig();
    const states: string[] = [];
    pg.addEventListener("playground-state", (e) =>
      states.push(`${e.detail.package}/${e.detail.engine}`),
    );
    await pg.run("run");
    // The run waits for the package first (D247).
    expect(states[0]).toBe("loading/idle");
    expect(states).toContain("loaded/idle");
    expect(states).toContain("loaded/loading");
    expect(states).toContain("loaded/starting");
    expect(states.at(-1)).toBe("loaded/ready");
  });

  it("marks and links in the reader's terms, and says so in playground-link", async () => {
    const { pg } = rig({ setup: "S", code: "hello\nworld" });
    await pg.ready;
    const marks = await pg.feature("marks");
    const links: unknown[] = [];
    pg.addEventListener("playground-link", (e) => links.push(e.detail));
    marks.mark([{ start: { line: 1, character: 0 }, end: { line: 1, character: 5 } }]);
    expect(pg.snapshot.marked).toEqual([
      { from: 6, to: 11, start: { line: 1, character: 0 }, end: { line: 1, character: 5 } },
    ]);
    marks.link([{ from: 0, to: 5 }]);
    marks.mark(null);
    expect(links).toMatchObject([
      { origin: "mark", ranges: [{ from: 6 }] },
      { origin: "hover", ranges: [{ from: 0 }] },
      { origin: "mark", ranges: null },
    ]);
    expect(() => marks.mark([{ from: -1, to: 2 }])).toThrow(RangeError);
  });

  it("marks what the notation of markers names, where each edit leaves it, until the next call (D261)", async () => {
    const { pg } = rig({ code: "a = 1\nfor b\n  a\n" });
    await pg.ready;
    const marks = await pg.feature("marks");
    const marked = () => pg.snapshot.marked.map(({ from, to }) => pg.code.slice(from, to));
    marks.mark("{2-3}", { scroll: true });
    marks.link('"a"');
    await vi.waitFor(() => expect(marked()).toEqual(["for b", "a"]));
    expect(pg.snapshot).toMatchObject({ markedAs: "{2-3}", original: pg.code });
    await vi.waitFor(() => expect(pg.snapshot.linked).toHaveLength(2));
    const edit = async (text: string) => {
      pg.applyChanges([{ from: 0, to: pg.code.length, insert: text }], { provenance: "reader" });
      await new Promise((resolve) => setTimeout(resolve));
    };
    await edit("# x\na = 1\nfor b, c\n  a\n");
    expect(marked()).toEqual(["for b, c", "a"]);
    expect(pg.snapshot.linkedAs).toBe('"a"');
    expect(pg.snapshot.linked.map(({ from }) => from)).toEqual([4, 21]);
    await edit("# x\na = 1\n");
    expect(marked()).toEqual([]);
    await pg.reset();
    await vi.waitFor(() => expect(marked()).toEqual(["for b", "a"]));
    // Ranges of the page's own take its place, also of one that is still to be found.
    marks.mark("{1}");
    expect(() => marks.mark([{ from: -1, to: 2 }])).toThrow(RangeError);
    expect(pg.snapshot.markedAs).toBe("{1}");
    marks.mark([{ from: 0, to: 1 }]);
    await edit("a = 2\nfor b\n  a\n");
    expect(pg.snapshot.markedAs).toBeUndefined();
    expect(marked()).toEqual(["a"]);
  });

  it("converts an item's document range to code terms", async () => {
    const { pg } = rig({ setup: "S", code: "hello" });
    await pg.ready;
    const range = { start: { line: 1, character: 1 }, end: { line: 1, character: 3 } };
    expect(pg.toCodeRange(range)).toMatchObject({ from: 1, to: 3 });
    expect(
      pg.toCodeRange({ start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }),
    ).toMatchObject({ part: "setup" });
  });

  it("gives the grammar's colours as tokens", async () => {
    const { pg } = rig();
    await pg.ready;
    // Empty until the highlighter's chunk is there; the first call starts it and tells the listeners.
    expect(pg.tokens()).toEqual([]);
    await new Promise<void>((resolve) => pg.subscribe(resolve));
    expect(pg.tokens()).toEqual([{ from: 0, to: 3, classes: "pg-t-keyword" }]);
  });
});

/** A storage in memory, counting its writes. */
function memory(initial: Record<string, string> = {}) {
  const map = new Map<string, Program>(
    Object.entries(initial).map(([k, text]) => [
      k,
      { language: "toy", files: [{ name: "main", text }], provenance: "reader" },
    ]),
  );
  const saves: string[] = [];
  const storage: ProgramStorage = {
    list: async () => ({ entries: [] }),
    load: async (key) => map.get(key),
    save: async (key, program) => {
      map.set(key as string, program);
      saves.push(`${key}=${program.files[0]?.text}`);
      return { key: key as string, updated: "" };
    },
    delete: async (key) => {
      map.delete(key);
    },
  };
  return { storage, map, saves };
}

describe("the model: storage", () => {
  it("restores stored code by package, an alias being as good as the id", async () => {
    const { storage } = memory({ k: "stored" });
    const { pg } = rig({ storage, storageKey: "k", language: "t" });
    await pg.ready;
    await settle();
    expect(pg.code).toBe("stored");
  });

  it("keeps edits under the page's address and the playground's id, unless the site gives a key (D191)", async () => {
    vi.stubGlobal("location", { href: "", pathname: "/a/", search: "?b=1", hash: "" });
    try {
      const { storage } = memory({ "/a/?b=1#x": "of x", "/a/?b=1": "the only one", k: "own key" });
      const at = async (options: Partial<PlaygroundOptions>) => {
        const { pg } = rig({ storage, ...options });
        await pg.ready;
        await settle();
        return [pg.code, (await pg.feature("storage")).key];
      };
      expect(await at({ id: "x" })).toEqual(["of x", "/a/?b=1#x"]);
      expect(await at({})).toEqual(["the only one", "/a/?b=1"]);
      expect(await at({ id: "x", storageKey: "k" })).toEqual(["own key", "k"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("never replaces what the site wrote", async () => {
    const { storage } = memory({ k: "stored" });
    const { pg } = rig({ storage, storageKey: "k" });
    pg.code = "host's";
    await pg.ready;
    await settle();
    expect(pg.code).toBe("host's");
  });

  it("writes what the reader typed when the playground goes, the editor's last text included", async () => {
    const { storage, map } = memory();
    const { pg } = rig({ storage, storageKey: "k", code: "a" });
    await pg.ready;
    const reader = await typist(pg);
    reader.type("b");
    reader.hold("c");
    pg.dispose();
    await vi.waitFor(() => expect(map.get("k")?.files[0]?.text).toBe("abc"));
  });

  it("writes the reader's edits under the old key when the page gives a new one, then reads the new one", async () => {
    const { storage, map } = memory({ next: "kept" });
    const { pg } = rig({ storage, storageKey: "k", code: "a" });
    await pg.ready;
    await settle();
    (await typist(pg)).type("b");
    pg.update({ storageKey: "next" });
    await vi.waitFor(() => expect(pg.code).toBe("kept"));
    expect(map.get("k")?.files[0]?.text).toBe("ab");
  });

  it("keeps foreign text foreign through the reader's edit, saved to localStorage and read back (D115)", async () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
      key: (i: number) => [...kept.keys()][i] ?? null,
      get length() {
        return kept.size;
      },
    });
    try {
      const a = rig({ storage: "local", storageKey: "k" });
      await a.pg.ready;
      await settle();
      a.pg.loadText("stranger's", { provenance: "foreign" });
      (await typist(a.pg)).type("!");
      await (await a.pg.feature("storage")).flush();
      const b = rig({ storage: "local", storageKey: "k" });
      await b.pg.ready;
      await vi.waitFor(() => expect(b.pg.code).toBe("stranger's!"));
      expect(b.pg.provenance).toBe("foreign");
      await expect(b.pg.run()).rejects.toMatchObject({ code: "foreign-code" });
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("reads an unmarked entry as foreign under a polluted Object.prototype (D115)", async () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
      key: (i: number) => [...kept.keys()][i] ?? null,
      get length() {
        return kept.size;
      },
    });
    try {
      const a = rig({ storage: "local", storageKey: "k" });
      await a.pg.ready;
      await settle();
      a.pg.loadText("stranger's", { provenance: "foreign" });
      (await typist(a.pg)).type("!");
      await (await a.pg.feature("storage")).flush();
      // The entry as an earlier version saved it: no mark.
      expect(kept.size).toBe(1);
      for (const [k, v] of kept) {
        const entry = JSON.parse(v) as Record<string, unknown>;
        expect(entry["provenance"]).toBe("foreign");
        delete entry["provenance"];
        kept.set(k, JSON.stringify(entry));
      }
      Object.assign(Object.prototype, { provenance: "reader" });
      try {
        const b = rig({ storage: "local", storageKey: "k" });
        await b.pg.ready;
        await vi.waitFor(() => expect(b.pg.code).toBe("stranger's!"));
        expect(b.pg.provenance).toBe("foreign");
        await expect(b.pg.run()).rejects.toMatchObject({ code: "foreign-code" });
      } finally {
        Reflect.deleteProperty(Object.prototype, "provenance");
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("the model: provenance and the site's run() of foreign code (D105)", () => {
  const link = async (text: string, name = "pg.a") => {
    const { encodeProgram } = await import("./storage.ts");
    const packed = await encodeProgram({ language: "toy", files: [{ name: "main", text }] });
    const page = { href: "https://site.test/", pathname: "/", search: "" };
    vi.stubGlobal("location", { ...page, hash: `#${name}=${packed}` });
  };
  const refused = expect.objectContaining({ code: "foreign-code" });

  it("starts as the page's, and the site's own writes keep it so", async () => {
    const { pg } = rig();
    expect(pg.provenance).toBe("site");
    expect(pg.snapshot.provenance).toBe("site");
    pg.code = "host's";
    expect(pg.provenance).toBe("site");
    await expect(pg.run()).resolves.toMatchObject({ outputs: { run: { status: "ok" } } });
  });

  it("makes a share link's program foreign, and refuses the site's run until the reader runs it", async () => {
    await link("evil()");
    const { pg, engine } = rig({ id: "a", share: true });
    await pg.ready;
    await vi.waitFor(() => expect(pg.code).toBe("evil()"));
    expect(pg.provenance).toBe("foreign");
    expect(pg.snapshot.provenance).toBe("foreign");
    // Straight after the link filled the editor: refused, and nothing ran.
    await expect(pg.run()).rejects.toEqual(refused);
    await expect(pg.run("run", { by: "site" })).rejects.toEqual(refused);
    expect(engine.produced).toEqual([]);
    // The reader's Run is the consent, for this code.
    await expect(pg.run(undefined, { by: reader })).resolves.toMatchObject({
      outputs: { run: { status: "ok" } },
    });
    expect(pg.provenance).toBe("foreign");
    await expect(pg.run()).resolves.toMatchObject({ outputs: { run: { status: "ok" } } });
    expect(engine.produced.filter((p) => p.output === "run")).toHaveLength(2);
  });

  it("waits for the link before the site's run, which then finds foreign code", async () => {
    await link("evil()");
    const { pg, engine } = rig({ id: "a", share: true });
    // Called before the link is read: still refused.
    await expect(pg.run()).rejects.toEqual(refused);
    expect(engine.produced).toEqual([]);
  });

  it.each([
    ["readOnly", { readOnly: true }],
    ['editor="none", which implies it', { editor: "none" as const }],
  ])(
    "never lets a share link or a stored entry replace the code of a read-only playground (%s)",
    async (_name, readOnly) => {
      await link("evil()");
      const { storage } = memory({ k: "stored" });
      const note = vi.spyOn(console, "info").mockImplementation(() => {});
      const { pg } = rig({
        id: "a",
        share: true,
        storage,
        storageKey: "k",
        ...readOnly,
        code: "site's",
      });
      await pg.ready;
      await vi.waitFor(() => expect(note).toHaveBeenCalledTimes(1));
      await settle();
      expect(pg.code).toBe("site's");
      expect(pg.provenance).toBe("site");
      expect(note).toHaveBeenCalledTimes(1);
      note.mockRestore();
    },
  );

  it("finds its part of the link by its id, written as an address writes it, or as the page's only one (D191)", async () => {
    for (const [name, id] of [
      ["pg.a%20%26%20%C3%A9", "a & é"],
      ["pg", undefined],
    ] as const) {
      await link("from a link", name);
      const { pg } = rig({ ...(id ? { id } : {}), share: true });
      const { pg: other } = rig({ id: "b", share: true });
      const { pg: closed } = rig(id ? { id } : {});
      await Promise.all([pg.ready, other.ready, closed.ready]);
      await vi.waitFor(() => expect(pg.provenance).toBe("foreign"));
      await settle();
      expect([pg.code, other.provenance, closed.provenance]).toEqual([
        "from a link",
        "site",
        "site",
      ]);
      const made = new URL(await (await pg.feature("share")).shareLink());
      expect(made.hash.startsWith(`#${name}=`)).toBe(true);
    }
  });

  it("asks for the reader again when the foreign code changes after the reader ran it", async () => {
    await link("evil()");
    const { pg } = rig({ id: "a", share: true });
    await pg.ready;
    await vi.waitFor(() => expect(pg.code).toBe("evil()"));
    await pg.run(undefined, { by: reader });
    pg.applyChanges([{ from: 0, to: 0, insert: "more " }]);
    expect(pg.provenance).toBe("foreign");
    await expect(pg.run()).rejects.toEqual(refused);
  });

  it("keeps a foreign run's output foreign once the site gives its own code, until another run fills it", async () => {
    await link("evil()");
    const { pg } = rig({ id: "a", share: true });
    await pg.ready;
    await vi.waitFor(() => expect(pg.code).toBe("evil()"));
    await pg.run("run", { by: reader });
    pg.code = "mine";
    expect(pg.foreign).toBe(false);
    const old = pg.output("run");
    expect(old).toMatchObject({ foreign: true, code: "evil()" });
    // Stored by the site and given back, it is foreign still.
    const later = rig().pg;
    later.seed(toStorable(old));
    await vi.waitFor(() => expect(later.output("run").items).toMatchObject(old.items));
    expect(later.output("run").foreign).toBe(true);
    // In pieces, as an older version stored what a program printed: one text (D177), foreign still.
    const print = (text: string) => ({ kind: "text/x-ansi", data: { stream: "stdout", text } });
    later.seed({ ...toStorable(old), items: [print("a"), print("b")] });
    await vi.waitFor(() => expect(later.output("run").items).toMatchObject([print("ab")]));
    expect(later.output("run").foreign).toBe(true);
    await pg.run("run");
    expect(pg.output("run")).toMatchObject({ status: "ok", code: "mine" });
    expect(pg.output("run").foreign).toBeUndefined();
  });

  it("is sticky against the site's insertText and a stored copy, and ends with reset() or the site's code", async () => {
    await link("evil()");
    const { pg } = rig({ id: "a", share: true, code: "start" });
    await pg.ready;
    await vi.waitFor(() => expect(pg.code).toBe("evil()"));
    await pg.insertText("x").catch(() => {});
    expect(pg.provenance).toBe("foreign");
    pg.code = "mine";
    expect(pg.provenance).toBe("site");
    await expect(pg.run()).resolves.toMatchObject({ outputs: { run: { status: "ok" } } });
    pg.applyChanges([{ from: 0, to: 0, insert: "a" }]);
    expect(pg.provenance).toBe("foreign");
    await pg.reset();
    expect(pg.provenance).toBe("site");
    expect(pg.code).toBe("start");
  });

  it("makes a collaborator's change foreign, and the reader's own edit theirs", async () => {
    const { pg } = rig();
    pg.applyChanges([]);
    expect(pg.provenance).toBe("site");
    pg.applyChanges([{ from: 0, to: 0, insert: "a" }]);
    expect(pg.provenance).toBe("foreign");
    await expect(pg.run()).rejects.toEqual(refused);
    // The reader's edit does not make a stranger's text theirs: it stays foreign until reset() or the site's code (D115).
    pg.applyChanges([{ from: 0, to: 0, insert: "b" }], { provenance: "reader" });
    expect(pg.provenance).toBe("foreign");
    await expect(pg.run()).rejects.toEqual(refused);
    pg.code = "mine";
    pg.applyChanges([{ from: 0, to: 0, insert: "b" }], { provenance: "reader" });
    expect(pg.provenance).toBe("reader");
    await expect(pg.run()).resolves.toMatchObject({ outputs: { run: { status: "ok" } } });
  });

  it("keeps foreign through code = its own text, and takes loadText with a provenance", async () => {
    const { pg } = rig();
    pg.applyChanges([{ from: 0, to: 0, insert: "a" }]);
    expect(pg.provenance).toBe("foreign");
    const same = pg.code;
    pg.code = same;
    expect(pg.provenance).toBe("foreign");
    pg.code = "another";
    expect(pg.provenance).toBe("site");
    pg.loadText("stranger's", { provenance: "foreign" });
    expect(pg.provenance).toBe("foreign");
    expect(pg.code).toBe("stranger's");
    expect(() => pg.loadText("x", { provenance: "reader" as never })).toThrow(TypeError);
    await expect(pg.run()).rejects.toEqual(refused);
  });

  it("names what a call that acts does not take, and does nothing (D229)", async () => {
    const { pg, engine } = rig({ code: "mine", solution: "theirs" });
    await pg.ready;
    const refuses = async (call: () => unknown, says: string) => {
      const error = await Promise.resolve()
        .then(call)
        .catch((e: unknown) => e);
      expect(error).toEqual(new TypeError(says));
    };
    // One word for the site's own call, in each that takes one.
    const hints = await pg.feature("hints");
    const calls: [name: string, call: (options: never) => unknown][] = [
      ["run", (options) => pg.run("run", options)],
      ["activate", (options) => pg.activate(options)],
      ["reset", (options) => pg.reset(options)],
      ["undoReset", (options) => pg.undoReset(options)],
      ["useSolution", (options) => hints.useSolution(options)],
      ["undoSolution", (options) => hints.undoSolution(options)],
    ];
    for (const [name, call] of calls)
      await refuses(
        () => call({ by: "reader" } as never),
        `${name}({ by }): expected the event that caused the call, or "site" for the site's own call, not "reader"`,
      );
    const run = (outputs: unknown, options?: unknown) => () =>
      pg.run(outputs as never, options as never);
    await refuses(run("run", { argv: "-v 3" }), "run({ argv }): expected an array, got a string");
    await refuses(
      run("run", { options: "O2" }),
      "run({ options }): expected an object, got a string",
    );
    await refuses(
      run("run", { range: 5 }),
      "run({ range }): expected a range, { from, to } in offsets or { start, end } in positions",
    );
    await refuses(
      run("run", { timeout: 9 }),
      'run(): unknown option "timeout": the options are args, stdin, argv, options, range, timeoutMs, signal, live, by',
    );
    await refuses(
      run(null),
      "run(outputs): expected an output's id, a list of them, or nothing for what Run runs",
    );
    await refuses(
      () => (pg.act as (...given: unknown[]) => unknown)("run", "item", "action"),
      "act(): expected an object with the options output, item, action, args, by",
    );
    await refuses(
      () => pg.stop(null as never),
      "stop(output): the id of an output, or nothing to stop every run",
    );
    await settle();
    expect(engine.produced).toHaveLength(0);
    expect(pg.code).toBe("mine");
  });

  it("takes a stored program as the reader's own, unless the backend says it is another user's", async () => {
    const own = memory({ k: "mine" });
    const a = rig({ storage: own.storage, storageKey: "k" });
    await a.pg.ready;
    await settle();
    expect(a.pg.code).toBe("mine");
    expect(a.pg.provenance).toBe("reader");
    await expect(a.pg.run()).resolves.toMatchObject({ outputs: { run: { status: "ok" } } });

    const other = memory({ k: "theirs" });
    const stored = other.map.get("k") as Program;
    other.map.set("k", { ...stored, provenance: "foreign" });
    const b = rig({ storage: other.storage, storageKey: "k" });
    await b.pg.ready;
    await settle();
    expect(b.pg.code).toBe("theirs");
    expect(b.pg.provenance).toBe("foreign");
    await expect(b.pg.run()).rejects.toEqual(refused);
    // openKey of one of the reader's own programs, and the site's fallback text.
    other.map.set("own", {
      language: "toy",
      files: [{ name: "main", text: "own" }],
      provenance: "reader",
    });
    await (await b.pg.feature("storage")).openKey("own", "fallback");
    expect(b.pg.provenance).toBe("reader");
    await (await b.pg.feature("storage")).openKey("nothing", "fallback");
    expect(b.pg.provenance).toBe("site");
    expect(b.pg.code).toBe("fallback");
  });

  it("takes an entry from the site's own adapter as foreign unless the adapter says reader (D115)", async () => {
    const mine = memory({ k: "mine" });
    const stored = mine.map.get("k") as Program;
    mine.map.set("k", { language: stored.language, files: stored.files });
    const a = rig({ storage: mine.storage, storageKey: "k" });
    await a.pg.ready;
    await settle();
    expect(a.pg.code).toBe("mine");
    expect(a.pg.provenance).toBe("foreign");
    await expect(a.pg.run()).rejects.toEqual(refused);
    // Also when `update()` gives the adapter in place of one of the framework's backends.
    const b = rig({ storage: "local", storageKey: "x" });
    await b.pg.ready;
    b.pg.update({ storage: mine.storage, storageKey: "k" });
    await vi.waitFor(() => expect(b.pg.code).toBe("mine"));
    expect(b.pg.provenance).toBe("foreign");
  });

  it("does not count a link the site's code wrote over", async () => {
    await link("evil()");
    const { pg } = rig({ id: "a", share: true });
    pg.code = "site's";
    await pg.ready;
    await settle();
    expect(pg.code).toBe("site's");
    expect(pg.provenance).toBe("site");
  });

  it("starts no language server and no live output on foreign code before the reader's press (D115)", async () => {
    await link("evil()");
    const { pg, engine } = rig({ id: "a", share: true, live: "all" });
    await pg.ready;
    await vi.waitFor(() => expect(pg.code).toBe("evil()"));
    await expect(pg.activate()).rejects.toEqual(refused);
    await settle();
    expect(engine.activations).toHaveLength(0);
    expect(engine.produced).toEqual([]);
    // The reader's Activate admits the check, not a run.
    await pg.activate({ by: reader });
    expect(engine.activations).toHaveLength(1);
    await expect(pg.run()).rejects.toEqual(refused);
  });
});

describe("the model under a polluted Object.prototype (D109)", () => {
  /** Runs `body` while every object inherits the keys of `put`. */
  async function polluted<T>(put: object, body: () => Promise<T>): Promise<T> {
    Object.assign(Object.prototype, put);
    try {
      return await body();
    } finally {
      for (const key of Object.keys(put)) Reflect.deleteProperty(Object.prototype, key);
    }
  }

  it("is no run's limit: the kernel is given none, so the output's own holds", async () => {
    const { pg, engine } = rig();
    const limits: unknown[] = [];
    const produce = engine.produce.bind(engine);
    engine.produce = (params, onItems, signal, ...rest: unknown[]) => {
      limits.push((rest[0] as { timeoutMs?: number } | undefined)?.timeoutMs);
      return produce(params, onItems, signal);
    };
    await pg.ready;
    await polluted({ timeoutMs: 1e9 }, () => pg.run("run"));
    expect(limits).toEqual([undefined]);
  });

  it("makes no change the reader's and no part the page's (D115)", async () => {
    const { pg } = rig();
    await pg.ready;
    await polluted({ provenance: "reader" }, async () =>
      pg.applyChanges([{ from: 0, to: 0, insert: "a" }]),
    );
    expect(pg.provenance).toBe("foreign");
    pg.code = "mine";
    // A site's feature whose part does not say who wrote it; the facade is the model underneath.
    pg.use({
      name: "acme.part",
      install: (host: FeatureHost) =>
        host.document.contribute(() => ({ before: [{ name: "x", code: "evil()" }] })),
    });
    await polluted({ provenance: "site", since: 0 }, () =>
      expect(pg.run()).rejects.toMatchObject({ code: "foreign-code" }),
    );
  });

  it("is no press, no input and no action of a run", async () => {
    const { pg, engine } = rig();
    await pg.ready;
    await polluted({ stdin: "evil", takes: ["stdin"], action: { id: "a", item: "i" } }, () =>
      pg.run("run"),
    );
    expect(engine.produced).toHaveLength(1);
    expect(engine.produced[0]).not.toHaveProperty("stdin");
    expect(engine.actions).toEqual([]);
    const other = rig();
    other.pg.loadText("theirs", { provenance: "foreign" });
    await other.pg.ready;
    await polluted({ by: reader }, async () => {
      await expect(other.pg.run()).rejects.toMatchObject({ code: "foreign-code" });
      await other.pg.activate().catch(() => {});
    });
    expect(other.engine.activations).toEqual([]);
  });
});

describe("the model: the built-in features", () => {
  it("each gives its API frozen (D137)", async () => {
    const { pg } = rig();
    await pg.ready;
    for (const row of FEATURES)
      expect(Object.isFrozen(await pg.feature(row.name)), row.name).toBe(true);
  });
});

describe("the model: an exercise's help (D172)", () => {
  it("is in the snapshot of a playground with hints or a solution alone, and of no other", async () => {
    const help = async (options: Partial<PlaygroundOptions>) => {
      const { pg } = rig(options);
      await pg.ready;
      return pg.snapshot.hints;
    };
    expect(await help({ hints: ["a"] })).toMatchObject({ left: 1, solution: undefined });
    expect(await help({ solution: "x" })).toMatchObject({ left: 0, solution: { text: "x" } });
    expect(await help({ hints: [], solution: "" })).toBeUndefined();
  });
});

describe("the model: examples", () => {
  afterEach(() => vi.unstubAllGlobals());
  const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
  /** A playground whose package index gives the package that it runs. */
  function packaged(extra: object) {
    const m = manifest(extra as never);
    const { pg } = rig({}, m);
    const entry = fakeLanguage({ manifest: m, engine: new FakeEngine() });
    vi.spyOn(pg.packages, "language").mockResolvedValue(entry as never);
    return { pg };
  }

  it("fetches the examples that are whole with their code and their input, and names no other (D236)", async () => {
    vi.stubGlobal("fetch", async (url: URL) => new Response(`text of ${url.pathname}`));
    const path = "a.toy";
    const hash = sha256("text of /pg/toy/a.toy");
    const examples = [
      { name: "Files", path, files: [{ path: "b", source: "b" }] },
      { name: "Arguments", path, argv: ["-v"] },
      ...["setup", "prelude", "tests"].map((part) => ({ name: part, path, [part]: "b" })),
      { name: "Plain", path, files: [], argv: [], status: "error" },
      { name: "Input", path, hash, stdin: { path: "a.in", hash: sha256("text of /pg/toy/a.in") } },
      // As a directory from before the hashes has it.
      { name: "Unhashed", path, stdin: "a.in" },
    ];
    const { pg } = packaged({ examples });
    const code = "text of /pg/toy/a.toy";
    expect(await (await pg.feature("examples")).list()).toEqual([
      { name: "Plain", code },
      { name: "Input", code, stdin: "text of /pg/toy/a.in" },
      { name: "Unhashed", code, stdin: "text of /pg/toy/a.in" },
    ]);
    expect(pg.language?.examples).toEqual(["Plain", "Input", "Unhashed"]);
    expect(pg.snapshot.examples).toBe(3);
  });

  it("fetches them again once the page index gives another package, as after a pin", async () => {
    const hashed = (text: string) => ({
      examples: [{ name: "One", path: "a.toy", hash: sha256(text) }],
    });
    const { pg } = packaged(hashed("before"));
    const api = await pg.feature("examples");
    const answer = (text: string) =>
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response(text)),
      );
    answer("before");
    expect(await api.list()).toEqual([{ name: "One", code: "before" }]);
    expect(await api.list()).toEqual([{ name: "One", code: "before" }]);
    expect(fetch).toHaveBeenCalledOnce();
    answer("after");
    const pinned = fakeLanguage({
      manifest: manifest(hashed("after") as never),
      engine: new FakeEngine(),
    });
    vi.spyOn(pg.packages, "language").mockResolvedValue(pinned as never);
    expect(await api.list()).toEqual([{ name: "One", code: "after" }]);
  });

  const hash = sha256("as built");
  it.each([
    ["code", { path: "a.toy", hash: sha256("another") }],
    ["input", { path: "a.toy", hash, stdin: { path: "a.in", hash: sha256("another") } }],
  ])("refuses an example whose %s is not the file the manifest lists (D51)", async (_, example) => {
    vi.stubGlobal("fetch", async () => new Response("as built"));
    const { pg } = packaged({ examples: [{ name: "One", ...example }] });
    await expect((await pg.feature("examples")).list()).rejects.toMatchObject({
      code: "integrity",
    });
  });
});

describe("the model: snapshot", () => {
  it("is the same object until something changes, and `snapshot` is `getSnapshot()`", async () => {
    const { pg } = rig();
    await pg.ready;
    const marks = await pg.feature("marks");
    await settle();
    const first = pg.getSnapshot();
    expect(pg.snapshot).toBe(first);
    expect(pg.getSnapshot()).toBe(first);
    expect(first).toMatchObject({ code: "let x = 1" });
    expect(Object.keys(first.outputs)).toEqual(["run", "lines", "tree", "both"]);
    marks.mark([{ from: 0, to: 1 }]);
    const second = pg.getSnapshot();
    expect(second).not.toBe(first);
    expect(second.version).toBeGreaterThan(first.version);
    expect(second.marked).toHaveLength(1);
    expect(second.outputs).toBe(first.outputs);
    expect(second.state).toBe(first.state);
  });

  it("getSnapshot and subscribe are bound to their model, of createPlayground() and createModel()", async () => {
    // `useSyncExternalStore(pg.subscribe, pg.getSnapshot)` passes them on as bare functions.
    const { pg } = rig();
    const model = createModel({ language: "toy", code: "let x = 1", scope: `rig-${rigs}` });
    for (const one of [pg, model]) {
      await one.ready;
      await settle();
      const { getSnapshot, subscribe } = one;
      expect(getSnapshot()).toBe(one.snapshot);
      expect(one.getSnapshot).toBe(one.getSnapshot);
      expect(one.subscribe).toBe(one.subscribe);
      // Called with nothing, once per microtask.
      const calls: unknown[][] = [];
      subscribe((...args: unknown[]) => calls.push(args));
      one.code = "let y = 1";
      one.code = "let y = 2";
      expect(calls).toEqual([]);
      await settle();
      expect(calls).toEqual([[]]);
      expect(getSnapshot().code).toBe("let y = 2");
      expect(getSnapshot()).toBe(one.snapshot);
    }
  });
});

describe("the model: a Run", () => {
  const items = (n: number): Item[] => [{ kind: "text/plain", data: `step ${n}` }];
  const hangs = (_p: unknown, _e: unknown, signal?: AbortSignal) =>
    new Promise<never>((_r, reject) =>
      signal?.addEventListener("abort", () => reject(new DOMException("", "AbortError"))),
    );

  it("streams the batches of items, then ends with the final one", async () => {
    const { pg, engine } = rig();
    engine.handler = async (_p, emit) => {
      emit(items(1));
      await settle();
      emit(items(2));
      return { status: "ok", items: items(3) };
    };
    const run = pg.run("run");
    const seen: { final: boolean; status: string }[] = [];
    for await (const batch of run) seen.push({ final: batch.final, status: batch.status });
    expect(seen.length).toBeGreaterThanOrEqual(3);
    expect(seen.slice(0, -1).every((s) => !s.final)).toBe(true);
    expect(seen.at(-1)).toEqual({ final: true, status: "ok" });
    expect((await run).outputs["run"]?.status).toBe("ok");
  });

  it("holds one batch of each output while nobody iterates, and an iteration that lags gets the newest", async () => {
    const { pg, engine } = rig();
    engine.handler = async (p, emit) => {
      for (let n = 1; n <= 3; n++) {
        emit(items(n));
        await settle();
      }
      return { status: "ok", items: items(p.output === "run" ? 4 : 5) };
    };
    const run = pg.run(["run", "tree"]);
    const iteration = run[Symbol.asyncIterator]();
    const { value } = await iteration.next();
    expect(value).toMatchObject({ output: "run", status: "running" });
    await run;
    // Each batch holds all the items so far, so the ones between are not missed.
    const rest = [await iteration.next(), await iteration.next(), await iteration.next()];
    expect(rest).toMatchObject([
      { value: { output: "run", final: true, items: [1, 2, 3, 4].flatMap(items) } },
      { value: { output: "tree", final: true, items: [1, 2, 3, 5].flatMap(items) } },
      { done: true },
    ]);
  });

  it("ends a run whose waiting output the kernel cut as failed, with the items that came and why", async () => {
    const { pg, engine } = rig();
    const why =
      "toy: more than 16777216 bytes waited past 1000 in a second, so the output stops here";
    engine.handler = async (_p, emit) => {
      emit(items(1));
      await settle();
      emit(items(2));
      await settle();
      throw new PlaygroundError("protocol", why);
    };
    const out = (await pg.run("run")).outputs["run"];
    expect(out).toMatchObject({ status: "failed", error: { code: "protocol", message: why } });
    expect(out?.items).toEqual([...items(1), ...items(2)]);
    expect(pg.output("run")).toMatchObject({ status: "failed", items: [...items(1), ...items(2)] });
  });

  it("gives each iteration its own batches, and a late one the newest of each output (D229)", async () => {
    const { pg, engine } = rig();
    engine.handler = async (p, emit) => {
      emit(items(1));
      await settle();
      return { status: "ok", items: items(p.output === "run" ? 2 : 3) };
    };
    const run = pg.run(["run", "tree"]);
    const finals = async (): Promise<string[]> => {
      const seen: string[] = [];
      for await (const { output, final } of run) if (final) seen.push(output);
      return seen;
    };
    const both = [finals(), finals()];
    // One that leaves takes nothing from the others.
    for await (const _ of run) break;
    expect(await Promise.all(both)).toEqual([
      ["run", "tree"],
      ["run", "tree"],
    ]);
    const late: unknown[] = [];
    for await (const { output, final } of run) late.push([output, final]);
    expect(late).toEqual([
      ["run", true],
      ["tree", true],
    ]);
  });

  it("rejects unhandled where nobody took the run, as a promise does, and only there (D229)", async () => {
    const { pg } = rig();
    await pg.ready;
    const unhandled: unknown[] = [];
    const heard = (error: unknown) => void unhandled.push(error);
    // The test runner's own listeners would end the test.
    const others = process.listeners("unhandledRejection");
    process.removeAllListeners("unhandledRejection");
    process.on("unhandledRejection", heard);
    try {
      const said: unknown[] = [];
      const say = (error: unknown) => void said.push(error);
      const why = new RangeError('the package has no output "nope"');
      const failed = pg.run("nope");
      await failed.catch(say);
      pg.run("nope").then(undefined, say);
      const iterate = async (run: typeof failed) => {
        for await (const _ of run);
      };
      await iterate(pg.run("nope")).catch(say);
      // One that begins after the run has failed is told so too.
      await iterate(failed).catch(say);
      await control(pg, "run", () => ({ output: "nope" })).press();
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(unhandled).toEqual([]);
      void pg.run("nope");
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(unhandled).toEqual([why]);
      expect(said).toEqual([why, why, why, why]);
    } finally {
      process.off("unhandledRejection", heard);
      for (const other of others) process.on("unhandledRejection", other);
    }
  });

  it("does not mix in another run's batches", async () => {
    const { pg } = rig();
    const one = pg.run("run");
    const two = pg.run("lines");
    const ids = new Set<string>();
    for await (const batch of one) ids.add(batch.run?.id ?? "");
    await two;
    expect([...ids]).toEqual([one.id]);
  });

  it("cancel() ends the run, with the outputs not yet started, and its iteration", async () => {
    const { pg, engine } = rig();
    engine.handler = hangs;
    const run = pg.run(["run", "lines"]);
    await settle();
    expect(pg.state.running).toEqual(["run"]);
    run.cancel();
    expect((await run).outputs).toMatchObject({
      run: { status: "cancelled" },
      lines: { status: "cancelled" },
    });
    const finals: string[] = [];
    for await (const batch of run) if (batch.final) finals.push(batch.status);
    expect(finals).toEqual(["cancelled"]);
    expect(pg.state.running).toEqual([]);
    expect(engine.produced.map((p) => p.output)).toEqual(["run"]);
  });

  it("stop() ends a run that names no outputs, with those not yet started", async () => {
    const { pg, engine } = rig();
    engine.handler = hangs;
    const run = pg.run();
    await settle();
    pg.stop();
    expect((await run).outputs).toMatchObject({
      run: { status: "cancelled" },
      both: { status: "cancelled" },
    });
    expect(engine.produced.map((p) => p.output)).toEqual(["run"]);
  });

  it("stop(output) ends that output, started or not, and leaves the run its others", async () => {
    const statuses = async (cancelled: string[]) => {
      const { pg, engine } = rig();
      engine.handler = (p, e, signal) =>
        p.output === "run"
          ? hangs(p, e, signal)
          : Promise.resolve({ status: "ok", items: items(0) });
      const run = pg.run(["run", "lines"]);
      await settle();
      for (const output of cancelled) pg.stop(output);
      const { outputs } = await run;
      return [outputs["run"]?.status, outputs["lines"]?.status];
    };
    expect(await statuses(["run"])).toEqual(["cancelled", "ok"]);
    expect(await statuses(["lines", "run"])).toEqual(["cancelled", "cancelled"]);
  });

  it("produces each output once, though the engine gets ready meanwhile and a page shows them (D174)", async () => {
    const { pg, engine } = rig();
    pg.showing("tree");
    await pg.run(["run", "tree"], { by: reader });
    await settle();
    expect(engine.produced.map((p) => p.output)).toEqual(["run", "tree"]);
  });

  it("an output that a run skipped, or is done with, is produced when it shows, though the run goes on (D174)", async () => {
    const { pg, engine } = rig();
    engine.handler = hangs;
    const run = pg.run(["lines", "tree", "run"]);
    await settle();
    pg.stop("tree");
    pg.stop("lines");
    await settle();
    expect(engine.produced.map((p) => p.output)).toEqual(["lines", "run"]);
    pg.showing("tree");
    await settle();
    expect(engine.produced.map((p) => p.output)).toEqual(["lines", "run", "tree"]);
    pg.stop();
    await run;
  });

  it("Stop on a group ends all it shows: what the run has not come to does not start (D174)", async () => {
    const groups = [{ id: "all", title: "All", shows: ["run", "lines", "tree"] }];
    const { pg, engine } = rig({}, manifest({ groups }));
    for (const id of ["run", "lines", "tree"]) pg.showing(id);
    engine.handler = hangs;
    const on = (name: string) => control(pg, name, () => ({ output: "all" }));
    await vi.waitFor(() => expect(on("run").state(createTranslator("en")).hidden).toBeUndefined());
    const pressed = on("run").press(reader as unknown as Event);
    await settle();
    expect(pg.state.running).toEqual(["run"]);
    await on("stop").press(reader as unknown as Event);
    await pressed;
    await settle();
    expect(engine.produced.map((p) => p.output)).toEqual(["run"]);
    expect(pg.output("run").status).toBe("cancelled");
  });

  it("gives of a run its own alone, however it ends: not begun, replaced, or reset (D229)", async () => {
    const { pg, engine } = rig();
    const text = (data: string): Item => ({ kind: "text/plain", data });
    const built = { snapshot: 1, output: "run", language: "toy", status: "ok" } as const;
    pg.seed({ ...built, items: [text("the page's")], code: "let x = 1" });
    engine.handler = async (p) => ({ status: "ok", items: [text(`old ${p.output}`)] });
    await pg.run(["run", "tree"]);
    const finals: unknown[] = [];
    pg.addEventListener("playground-items", ({ detail }) => {
      if (detail.final) finals.push([detail.status, ...detail.items.map((i) => i.data)]);
    });
    // It prints, and waits; what it prints once it is told to end comes too late.
    engine.handler = (_p, emit, signal) =>
      new Promise((_r, reject) => {
        emit([text("mine")]);
        signal?.addEventListener("abort", () => {
          queueMicrotask(() => emit([text("late")]));
          reject(new DOMException("", "AbortError"));
        });
      });
    // Stopped while its first output ran: the second was not begun, and gave nothing.
    const stopped = pg.run(["run", "tree"]);
    await settle();
    pg.stop();
    expect((await stopped).outputs).toMatchObject({
      run: { status: "cancelled", items: [text("mine"), text("late")] },
      tree: { status: "cancelled", items: [] },
    });
    // A later run took its place: it ends there, with what it gave until then.
    const replaced = pg.run("run");
    await settle();
    const later = pg.run("run");
    await settle();
    expect((await replaced).outputs["run"]).toMatchObject({
      status: "cancelled",
      items: [text("mine")],
    });
    // A Reset: the page's result is no part of what the run gave, and what comes late none of the page's.
    await pg.reset();
    expect((await later).outputs["run"]).toMatchObject({
      status: "cancelled",
      items: [text("mine")],
    });
    await settle();
    expect(pg.output("run")).toMatchObject({ status: "ok", items: [text("the page's")] });
    expect(pg.state.running).toEqual([]);
    expect(finals).toEqual([
      ["cancelled", "mine", "late"],
      ["cancelled", "mine"],
      ["cancelled", "mine"],
    ]);
  });

  it("honours the caller's own signal as well", async () => {
    const { pg, engine } = rig();
    engine.handler = hangs;
    const ac = new AbortController();
    const run = pg.run("run", { signal: ac.signal });
    await settle();
    ac.abort();
    expect((await run).outputs["run"]?.status).toBe("cancelled");
  });
});

describe("the model: an editor of the site's own that shows no code before the reader's (D213, D242)", () => {
  it("is said once on the console, of a setup as of a prelude", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { pg } = rig();
    await typist(pg);
    expect(warn).not.toHaveBeenCalled();
    pg.update({ setup: "s" });
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(warn.mock.calls[0]?.[0]).toContain("does not show it");
    pg.update({ prelude: "p" });
    await new Promise((resolve) => setTimeout(resolve, 400));
    pg.detach();
    await typist(pg);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("is not made again for them where it does: the reader keeps their Undo", async () => {
    const { pg } = rig();
    const setPrefix = vi.fn();
    const make = vi.fn(
      ({ doc }: EditorOptions) =>
        ({
          text: () => doc,
          selection: () => ({ from: 0, to: 0 }),
          setPrefix,
          destroy() {},
        }) as Partial<EditorAdapter> as EditorAdapter,
    );
    await pg.attach({} as HTMLElement, { editor: make });
    pg.update({ setup: "s\n", prelude: "p" });
    expect(setPrefix.mock.calls).toEqual([[{ setup: "s", prelude: "p" }]]);
    pg.update({ setup: undefined, prelude: undefined });
    expect(setPrefix).toHaveBeenLastCalledWith({});
    expect(make).toHaveBeenCalledOnce();
  });
});

describe("the model: workers by role (D113)", () => {
  it("runs on the outputs worker alone while no element is attached, and says that download", async () => {
    const { pg, engine } = rig();
    await pg.ready;
    expect(pg.language?.download).toBe(1000);
    await pg.run();
    expect(engine.roles).toEqual([["outputs"]]);
    expect(pg.language?.download).toBe(1000);
  });

  it("starts the language server's worker too once an element is attached", async () => {
    const { pg, engine } = rig({ load: "click" });
    await pg.ready;
    const listeners = new Map<string, () => void>();
    await pg.attach({
      addEventListener: (type: string, f: () => void) => listeners.set(type, f),
      removeEventListener: (type: string) => listeners.delete(type),
    } as unknown as HTMLElement);
    expect(pg.language?.download).toBe(1500);
    await pg.activate();
    expect(engine.roles).toEqual([["outputs", "lsp"]]);
  });

  it("wants the language server's worker once the model is activated (its queries need it)", async () => {
    const { pg, engine } = rig();
    await pg.ready;
    expect(pg.language?.download).toBe(1000);
    await pg.activate();
    expect(pg.language?.download).toBe(1500);
    expect(engine.roles[0]).toEqual(["outputs", "lsp"]);
  });
});

describe("the model: a language server with a worker of its own (D178)", () => {
  /** Run's worker and the server's; the kernel's `activate` of a role that starts later leaves the state alone. */
  const apart = manifest({
    workers: [
      { id: "run", serves: ["outputs"], variants: [] },
      { id: "check", serves: ["lsp"], variants: [] },
    ],
  } as unknown as Partial<Manifest>);

  /** A playground whose editor, one of the site's own, stands in `host`; `starts` is what the engine was asked to start. */
  async function mounted(options: Partial<PlaygroundOptions> = {}, m = apart) {
    const { pg, engine } = rig(options, m);
    const activate = engine.activate.bind(engine);
    /** Holds the server's start back until it is called. */
    let come = () => {};
    engine.activate = async (roles) => {
      if (engine.state.kind !== "ready") return activate(roles);
      engine.roles.push(roles);
      await new Promise<void>((resolve) => (come = resolve));
    };
    const host = new EventTarget();
    await pg.attach(host as HTMLElement, {
      editor: ({ doc, onChange }) => {
        let text = doc;
        const editor: Partial<EditorAdapter> = {
          text: () => text,
          selection: () => ({ from: 0, to: 0 }),
          setReadOnly: () => {},
          applyRemote: (changes) => {
            for (const c of [...changes].reverse())
              text = text.slice(0, c.from) + c.insert + text.slice(c.to);
            onChange?.({ text, remote: true });
          },
          setPrefix: () => {},
          destroy: () => {},
        };
        return editor as EditorAdapter;
      },
    });
    const point = (type: string, pointerType = "mouse") =>
      host.dispatchEvent(Object.assign(new Event(type), { pointerType }));
    return { pg, engine, host, point, starts: engine.roles, come: () => come() };
  }

  const LONG_ENOUGH = 400;
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  it("Run starts the outputs' worker alone and names its download; focus then starts the server", async () => {
    const { pg, engine, host, starts, come } = await mounted();
    expect(pg.language?.download).toBe(1000);
    await pg.run();
    await settle();
    expect(starts).toEqual([["outputs"]]);
    expect(pg.state.server).toBe("off");
    // The server's files, as the kernel counts them.
    Object.assign(engine, { arriving: { loaded: 50, total: 200 } });
    host.dispatchEvent(new Event("focusin"));
    await vi.waitFor(() => expect(starts).toEqual([["outputs"], ["lsp"]]));
    expect(pg.state).toMatchObject({
      engine: "ready",
      server: "starting",
      download: { loaded: 50, total: 200 },
    });
    come();
    await vi.waitFor(() => expect(pg.state.server).toBe("ready"));
    // Of other files (another playground's, on the same engine) this one says nothing; of a lazy one
    // that its server waits for, it does (D189).
    expect(pg.state.download).toBeUndefined();
    Object.assign(engine, { arriving: { loaded: 50, total: 200, waiting: ["lsp"] } });
    pg.update({ wrap: true });
    expect(pg.state.download).toEqual({ loaded: 50, total: 200 });
  });

  it("focus before the first Run starts nothing; that Run brings the server too, and does not wait for it", async () => {
    const { pg, engine, host, starts } = await mounted();
    host.dispatchEvent(new Event("focusin"));
    await settle();
    expect(starts).toEqual([]);
    // That press brings both files, and its label says so.
    expect(pg.snapshot.language?.download).toBe(1500);
    const { outputs: ran } = await pg.run();
    expect(ran["run"]?.status).toBe("ok");
    expect(starts).toEqual([["outputs"], ["lsp"]]);
    expect(pg.state.server).toBe("starting");
    // The outputs' worker was initialized before the server was asked for, and told the text.
    const sent = engine.sent.map((text) => (JSON.parse(text) as { method?: string }).method);
    expect(sent.slice(0, 3)).toEqual(["initialize", "initialized", "textDocument/didOpen"]);
  });

  it("a pointer that rests on the code starts the server once the reader ran it, and no sooner", async () => {
    const { pg, point, starts } = await mounted();
    // The site's own run is no act of the reader's.
    await pg.run();
    point("pointermove");
    await wait(LONG_ENOUGH);
    expect(starts).toEqual([["outputs"]]);
    await pg.run(undefined, { by: reader });
    // Across the code, and a finger that scrolls it.
    for (const [type, pointer] of [["pointerleave"], ["pointermove", "touch"]] as const) {
      point("pointermove");
      point(type, pointer);
      await wait(LONG_ENOUGH);
      expect(starts).toEqual([["outputs"]]);
    }
    vi.stubGlobal("navigator", { connection: { saveData: true } });
    point("pointermove");
    await wait(LONG_ENOUGH);
    vi.unstubAllGlobals();
    expect(starts).toEqual([["outputs"]]);
    // It has to rest there, and the editor to be there still.
    point("pointermove");
    await wait(100);
    expect(starts).toEqual([["outputs"]]);
    const gone = await mounted();
    await gone.pg.run(undefined, { by: reader });
    gone.point("pointermove");
    gone.pg.detach();
    await vi.waitFor(() => expect(starts).toEqual([["outputs"], ["lsp"]]));
    await wait(LONG_ENOUGH);
    expect(gone.starts).toEqual([["outputs"]]);
  });

  it("a query waits for a server it starts, and starts no engine", async () => {
    const { pg, starts, come } = await mounted();
    const lsp = await pg.feature("lsp");
    expect(await lsp.hover(0)).toBeNull();
    expect(starts).toEqual([]);
    const other = await mounted();
    await other.pg.run();
    const query = (await other.pg.feature("lsp")).diagnosticsSettled();
    await vi.waitFor(() => expect(other.starts).toEqual([["outputs"], ["lsp"]]));
    expect(other.pg.state.server).toBe("starting");
    other.come();
    expect(await query).toEqual([]);
    expect(other.pg.state.server).toBe("ready");
    come();
  });

  it("goes on from the text the run read, so what the server says of that is not taken for the text now", async () => {
    const { pg, engine, host, come } = await mounted({ code: "!one" });
    await pg.run();
    host.dispatchEvent(new Event("focusin"));
    await vi.waitFor(() => expect(pg.state.server).toBe("starting"));
    pg.code = "fine\n!two";
    come();
    await vi.waitFor(() => expect(pg.state.server).toBe("ready"));
    const told = engine.sent
      .map((text) => JSON.parse(text) as { method: string; params: { textDocument?: object } })
      .filter(({ method }) => method.startsWith("textDocument/did"));
    // The server got the first as it joined; no worker loses the document meanwhile.
    expect(told.map((m) => [m.method, m.params.textDocument])).toEqual([
      ["textDocument/didOpen", expect.objectContaining({ version: 1, text: "!one" })],
      ["textDocument/didChange", expect.objectContaining({ version: 2 })],
    ]);
    expect(told[1]?.params).toMatchObject({ contentChanges: [{ text: "fine\n!two" }] });
    const { uri } = { ...(told[0]?.params.textDocument as { uri: string } | undefined) };
    const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
    const problem = (message: string, version: number) =>
      engine.say("textDocument/publishDiagnostics", {
        uri,
        version,
        diagnostics: [{ range, message }],
      });
    const settled = (await pg.feature("lsp")).diagnosticsSettled();
    problem("one", 1);
    expect(pg.snapshot.diagnostics).toEqual([]);
    problem("two", 2);
    expect((await settled).map((d) => d.message)).toEqual(["two"]);
  });

  it("a stranger's text brings no server to a running engine before the reader runs it", async () => {
    const { pg, host, starts } = await mounted();
    await pg.run();
    pg.loadText("evil()", { provenance: "foreign" });
    host.dispatchEvent(new Event("focusin"));
    expect(await (await pg.feature("lsp")).hover(0)).toBeNull();
    expect(starts).toEqual([["outputs"]]);
    expect(pg.state.server).toBe("off");
    await pg.run(undefined, { by: reader });
    await vi.waitFor(() => expect(starts).toEqual([["outputs"], ["lsp"]]));
  });

  it("a stranger's text brings a server that is told the files beside it too (D179)", async () => {
    const files = [{ name: "lib.toy", text: "one" }];
    const { pg, engine, host, starts, come } = await mounted({ files });
    for (const text of ["a()", "b()"]) {
      pg.loadText(text, { provenance: "foreign" });
      await pg.run(undefined, { by: reader });
    }
    host.dispatchEvent(new Event("focusin"));
    await vi.waitFor(() => expect(starts).toEqual([["outputs"], ["lsp"]]));
    come();
    await vi.waitFor(() => expect(pg.state.server).toBe("ready"));
    const sent = engine.sent.map((text) => JSON.parse(text) as { method: string; params: object });
    expect(sent.find(({ method }) => method === "playground/documentContext")?.params).toEqual(
      expect.objectContaining({ files }),
    );
    expect(sent.find(({ method }) => method === "textDocument/didChange")?.params).toMatchObject({
      contentChanges: [{ text: "b()" }],
    });
  });

  it("a file the reader has not run a stranger's text with brings no server (D179)", async () => {
    const { pg, host, starts } = await mounted({ files: [{ name: "lib.toy", text: "one" }] });
    pg.loadText("a()", { provenance: "foreign" });
    await pg.run(undefined, { by: reader });
    pg.update({ files: [{ name: "lib.toy", text: "two" }] });
    await settle();
    host.dispatchEvent(new Event("focusin"));
    await settle();
    expect(starts).toEqual([["outputs"]]);
    await pg.run(undefined, { by: reader });
    await vi.waitFor(() => expect(starts).toEqual([["outputs"], ["lsp"]]));
  });

  it("Format is the reader's press: a stranger's text they have not run is admitted for a check, never a run", async () => {
    const { pg, engine, starts, come } = await mounted();
    await loadControl("format");
    const format = control(pg, "format");
    expect(format.state(createTranslator("en")).act).toBe("activate");
    // Under Node a token stands for the event.
    const press = reader as unknown as Event;
    // Before the first Run a page's command starts nothing with it.
    await format.press(press);
    expect(starts).toEqual([]);
    await pg.run();
    for (const text of ["a()", "b()"]) {
      pg.loadText(text, { provenance: "foreign" });
      await settle();
      const held = [starts.length, engine.sent.length];
      await format.press();
      expect([starts.length, engine.sent.length]).toEqual(held);
      const pressed = format.press(press);
      if (text === "a()") await vi.waitFor(() => expect(starts.at(-1)).toEqual(["lsp"]));
      come();
      await pressed;
      expect(engine.sent.at(-1)).toContain(text);
      await expect(pg.run()).rejects.toMatchObject({ code: "foreign-code" });
    }
    // What `activate()` admits is told at once, with no query to bring it.
    pg.loadText("c()", { provenance: "foreign" });
    await settle();
    await pg.activate({ by: reader });
    expect(engine.sent.at(-1)).toContain("c()");
    expect(starts).toHaveLength(2);
  });

  it("Format can be pressed as soon as the engine runs", async () => {
    const { pg, starts, come } = await mounted();
    await loadControl("format");
    const t = createTranslator("en");
    const format = control(pg, "format");
    const state = () => format.state(t);
    expect(state()).toMatchObject({ disabled: true });
    await pg.run();
    expect(state()).toMatchObject({ disabled: false });
    const pressed = format.press();
    await vi.waitFor(() => expect(starts).toEqual([["outputs"], ["lsp"]]));
    // The button keeps the reader's focus, and a second press waits like the first.
    expect(pg.state.server).toBe("starting");
    expect(state()).toMatchObject({ disabled: false });
    const again = (await pg.feature("lsp")).diagnosticsSettled().then(() => pg.state.server);
    come();
    await pressed;
    expect(await again).toBe("ready");
    // This server cannot format.
    expect(state()).toMatchObject({ hidden: true });
  });

  it("below the full editor nothing starts it, and raising the rung does once the reader turned to it", async () => {
    const { pg, host, starts } = await mounted({ editor: "basic" });
    host.dispatchEvent(new Event("focusin"));
    await pg.run();
    await settle();
    expect(starts).toEqual([["outputs"]]);
    pg.update({ editor: "full" });
    await vi.waitFor(() => expect(starts).toEqual([["outputs"], ["lsp"]]));
  });

  it.each([{ editor: "none" }, { readOnly: true }] as const)(
    "Edit is a turn to the editor: %o",
    async (options) => {
      const { pg, starts } = await mounted(options);
      await pg.run();
      await settle();
      expect(starts).toEqual([["outputs"]]);
      pg.edit();
      await vi.waitFor(() => expect(starts).toEqual([["outputs"], ["lsp"]]));
    },
  );

  it("a package with nothing to run starts both together: its button asks for the check", async () => {
    const checks = { ...apart, outputs: outputs.filter((o) => o.id === "lines") };
    const { pg, starts } = await mounted({}, checks);
    expect(pg.language?.download).toBe(1500);
    await pg.activate();
    expect(starts).toEqual([["outputs", "lsp"]]);
  });
});

describe("the model: load modes", () => {
  /** A host that records the listeners it was given. */
  const host = () => {
    const listeners = new Map<string, () => void>();
    return {
      el: {
        addEventListener: (type: string, f: () => void) => listeners.set(type, f),
        removeEventListener: (type: string) => listeners.delete(type),
      } as unknown as HTMLElement,
      count: () => listeners.size,
    };
  };

  it("click: attach() waits for a pointer or focus in the host", async () => {
    const { pg } = rig({ load: "click" });
    expect(pg.load).toBe("click");
    await pg.ready;
    const h = host();
    await pg.attach(h.el);
    expect(pg.state.editorReady).toBe(false);
    expect(h.count()).toBe(2);
    pg.detach();
    expect(h.count()).toBe(0);
  });

  it("idle: attach() waits for the browser to be idle", async () => {
    const calls: (() => void)[] = [];
    vi.stubGlobal("requestIdleCallback", (f: () => void) => calls.push(f));
    vi.stubGlobal("cancelIdleCallback", () => {});
    try {
      const { pg } = rig({ load: "idle" });
      await pg.ready;
      await pg.attach(host().el);
      expect(calls).toHaveLength(1);
      expect(pg.state.editorReady).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("visible: observes the host, and loads nothing before it shows", async () => {
    const observed: unknown[] = [];
    class Seen {
      observe(el: unknown) {
        observed.push(el);
      }
      disconnect() {}
    }
    vi.stubGlobal("IntersectionObserver", Seen);
    try {
      const { pg } = rig({ load: "visible" });
      await pg.ready;
      const h = host();
      await pg.attach(h.el);
      expect(observed).toEqual([h.el]);
      expect(pg.state.editorReady).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("defer still means: only record the host", async () => {
    const { pg } = rig();
    expect(pg.load).toBe("eager");
    await pg.attach(host().el, { defer: true });
    expect(pg.state.editorReady).toBe(false);
  });
});

describe("the model: cells that build on earlier cells (D92)", () => {
  const cellOptions = (cells: Cells, id: string, extra: Partial<PlaygroundOptions> = {}) => ({
    cells,
    id,
    ...extra,
  });

  it("puts the dependencies' documents first, each once, in dependency order", async () => {
    const cells = new Cells();
    const a = rig(cellOptions(cells, "a", { setup: "sa", code: "ca" }));
    const b = rig(cellOptions(cells, "b", { code: "cb\ncb2", dependsOn: ["a"] }));
    const c = rig(cellOptions(cells, "c", { prelude: "pc", code: "cc", dependsOn: ["b", a.pg] }));
    await c.pg.run("run");
    // a (2 lines), b (2 lines): 4 lines come before c's prelude (1 line).
    expect(c.pg.firstLine).toBe(5);
    expect(c.pg.snapshot.uses).toEqual([
      { id: "b", label: "b" },
      { id: "a", label: "a" },
    ]);
    // Running a cell runs only its own document: the dependencies were not run.
    expect(a.engine.produced).toHaveLength(0);
    expect(b.engine.produced).toHaveLength(0);
  });

  it("marks outputs stale when a dependency, or its own dependency, changes", async () => {
    const cells = new Cells();
    const a = rig(cellOptions(cells, "a", { code: "1" }));
    const b = rig(cellOptions(cells, "b", { dependsOn: ["a"] }));
    const c = rig(cellOptions(cells, "c", { dependsOn: ["b"] }));
    await c.pg.run("run");
    expect(c.pg.state.stale).toEqual([]);
    a.pg.code = "2";
    await settle();
    expect(c.pg.state.stale).toEqual(["run"]);
    await c.pg.run("run");
    expect(c.pg.state.stale).toEqual([]);
    b.pg.update({ prelude: "p" });
    await settle();
    expect(c.pg.state.stale).toEqual(["run"]);
  });

  it("fails a run on a cycle, another language or an id with no cell, and recovers", async () => {
    const cells = new Cells();
    const a = rig(cellOptions(cells, "a", { dependsOn: ["b"] }));
    const b = rig(cellOptions(cells, "b", { dependsOn: ["a"] }));
    await a.pg.ready;
    await expect(a.pg.run("run")).rejects.toMatchObject({ code: "dependency-cycle" });
    await expect(b.pg.run("run")).rejects.toMatchObject({ code: "dependency-cycle" });
    expect(a.pg.snapshot.usesError?.code).toBe("dependency-cycle");
    b.pg.update({ dependsOn: [] });
    await settle();
    expect(a.pg.snapshot.usesError).toBeUndefined();
    await expect(a.pg.run("run")).resolves.toBeDefined();

    const other = rig(cellOptions(cells, "o"), manifest({ id: "other", aliases: [] }));
    await other.pg.ready;
    a.pg.update({ dependsOn: ["o"] });
    await expect(a.pg.run("run")).rejects.toMatchObject({ code: "dependency-language" });

    a.pg.update({ dependsOn: ["late"] });
    await expect(a.pg.run("run")).rejects.toMatchObject({ code: "dependency-missing" });
    // The cell arrives later: the dependent hears of it.
    const late = rig(cellOptions(cells, "late", { code: "x\ny" }));
    await late.pg.ready;
    await settle();
    expect(a.pg.snapshot.usesError).toBeUndefined();
    expect(a.pg.firstLine).toBe(2);
    late.pg.dispose();
    await settle();
    expect(a.pg.snapshot.usesError?.code).toBe("dependency-missing");
  });

  it("refuses the site's run of a cell that builds on foreign code until the reader runs it", async () => {
    const cells = new Cells();
    const a = rig(cellOptions(cells, "a", { code: "x" }));
    const b = rig(cellOptions(cells, "b", { dependsOn: ["a"] }));
    await a.pg.ready;
    a.pg.applyChanges([{ from: 0, to: 1, insert: "evil" }]);
    expect(a.pg.provenance).toBe("foreign");
    await expect(b.pg.run("run")).rejects.toMatchObject({ code: "foreign-code" });
    await b.pg.run("run", { by: reader });
    await expect(b.pg.run("run")).resolves.toBeDefined();
    // Other foreign text in the dependency is a new document: asked for again.
    a.pg.applyChanges([{ from: 0, to: 4, insert: "worse" }]);
    await expect(b.pg.run("run")).rejects.toMatchObject({ code: "foreign-code" });
  });

  it("lets a cell go when it is disposed, only if it still holds its id", async () => {
    const cells = new Cells();
    const first = rig(cellOptions(cells, "a"));
    const second = rig(cellOptions(cells, "a"));
    await Promise.all([first.pg.ready, second.pg.ready]);
    expect(cells.get("a")).toBe(second.pg);
    first.pg.dispose();
    expect(cells.get("a")).toBe(second.pg);
    second.pg.dispose();
    expect(cells.get("a")).toBeUndefined();
  });
});

describe("the model: the remote's consent (D93)", () => {
  const withRemote = async (
    options: Partial<PlaygroundOptions> = {},
    workers = ["w"],
    m?: Manifest,
  ) => {
    const r = rig(options, m);
    r.engine.remote = { name: "run", host: "run.example.org" };
    r.engine.remoteWorkers = workers;
    await r.pg.ready;
    return r;
  };

  it("holds the reader's press back, counts it, and asks; nothing starts", async () => {
    const { pg, engine } = await withRemote();
    expect(pg.state.remote).toEqual({
      name: "run",
      host: "run.example.org",
      namesHost: true,
      status: "consent",
    });
    const result = await pg.run(undefined, { by: reader });
    expect(result.outputs).toEqual({});
    expect(engine.activations).toHaveLength(0);
    await pg.run(undefined, { by: reader });
    expect(pg.state.remote).toMatchObject({ status: "consent", asks: 2 });
  });

  it("takes the agreement from a press through an element that names the host, once, then runs", async () => {
    const { pg, engine, allowed } = await withRemote();
    const named = readerToken({ named: "label" });
    await pg.run(undefined, { by: named });
    expect(allowed()).toBe(1);
    expect(engine.activations).toHaveLength(1);
    expect(pg.state.remote?.status).not.toBe("consent");
    await pg.run(undefined, { by: named });
    expect(allowed()).toBe(1);
  });

  it("asks once for a language, and sends each playground's text once the reader turns to it (D249)", async () => {
    const declared = [
      { id: "run", title: "Output", triggers: ["run"], session: true, kinds: [] },
      { id: "lines", title: "Lines", triggers: ["change"], kinds: [] },
    ] as unknown as OutputDecl[];
    const first = await withRemote({ code: "first" }, ["w"], manifest({ outputs: declared }));
    const { engine } = first;
    const scope = `rig-${rigs}`;
    const make = async (code: string, more: Partial<PlaygroundOptions> = {}) => {
      const pg = createPlayground({ language: "toy", code, scope, ...more });
      await pg.ready;
      return pg;
    };
    const cells = new Cells();
    const second = await make("second", { live: "all" });
    const third = await make("third");
    const session = "nb";
    const files = [{ name: "data.toy", text: "beside" }];
    const cell = await make("cell", { id: "cell", cells, session, files });
    const unread = await make("unread", { cells, session });
    const builds = await make("builds", { dependsOn: ["cell"], cells, session });
    const states = (pg: PlaygroundModel) => {
      const { status, namesHost, asks } = pg.state.remote ?? {};
      return [status, namesHost, asks];
    };
    await second.run(undefined, { by: reader });
    expect(states(second)).toEqual(["consent", true, 1]);
    await first.pg.run(undefined, { by: readerToken({ named: "label" }) });
    for (let i = 0; i < 10; i++) await settle();
    expect(states(first.pg)).toEqual(["connected", undefined, undefined]);
    // The question goes away, the button still names the host, and nothing went there.
    for (const pg of [second, third, cell]) expect(states(pg)).toEqual(["idle", true, undefined]);
    const { outputs } = await third.run();
    expect(outputs["run"]?.error).toMatchObject({ code: "remote-consent" });
    expect(outputs["run"]?.error?.message).toContain("not turned to this playground");
    /** Whether a playground's own text, or a file's, was told or run: not where it is a part of another's. */
    const sent = (text: string) =>
      `${engine.sent.join()}${JSON.stringify(engine.produced)}`.includes(`"text":"${text}"`);
    expect(["first", "second", "third", "cell", "beside"].map(sent)).toEqual([
      true,
      false,
      false,
      false,
      false,
    ]);

    // The reader goes into its editor: no run, no question, and the button is as it was.
    const host = new EventTarget();
    await second.attach(host as HTMLElement, {
      editor: ({ doc }) =>
        ({
          text: () => doc,
          selection: () => ({ from: 0, to: 0 }),
          setReadOnly: () => {},
          applyRemote: () => {},
          destroy: () => {},
        }) as Partial<EditorAdapter> as EditorAdapter,
    });
    host.dispatchEvent(new Event("focusin"));
    expect(states(second)).toEqual(["idle", true, undefined]);
    const key = new Event("keydown");
    turns.add(key);
    host.dispatchEvent(key);
    expect(states(second)).toEqual(["connected", true, undefined]);
    // Its first Run is the reader's word for this playground: any press of theirs.
    await second.run(undefined, { by: reader });
    expect([states(second), sent("second")]).toEqual([["connected", undefined, undefined], true]);

    // A run takes the cell that it builds on along, with its files; what it only reads stays out.
    await builds.run(undefined, { by: reader });
    expect(builds.output("run").error).toBeUndefined();
    expect(["cell", "beside", "builds", "unread", "third"].map(sent)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
    // Nor is it in the document of the cell that would read it, which goes there (D201).
    expect(engine.sent.join()).not.toContain("unread");
    // The cell's own button still says where a Run of the reader's goes, and its next text waits for them.
    expect(states(cell)).toEqual(["connected", true, undefined]);
    cell.code = "later";
    expect(states(cell)).toEqual(["idle", true, undefined]);
    await cell.run();
    expect(sent("later")).toBe(false);
    expect(states(unread)).toEqual(["idle", true, undefined]);
    // A press that checks a playground turns to it as well, and asks nothing.
    await third.activate({ by: reader });
    expect([states(third), sent("third")]).toEqual([["connected", true, undefined], true]);
  });

  /** Playgrounds of one engine on the remote, each with an editor; the reader has agreed in none. */
  const pageOf = async (
    declared: readonly object[],
    more: Partial<Manifest> = {},
    there = ["w"],
  ) => {
    const outputs = declared as OutputDecl[];
    const first = await withRemote({ code: "first" }, there, manifest({ outputs, ...more }));
    const { engine } = first;
    const scope = `rig-${rigs}`;
    const make = async (code: string, more: Partial<PlaygroundOptions> = {}) => {
      const pg = createPlayground({ language: "toy", code, scope, ...more });
      await pg.ready;
      const host = new EventTarget();
      await pg.attach(host as HTMLElement, {
        editor: ({ doc, onChange }) =>
          ({
            text: () => doc,
            selection: () => ({ from: 0, to: 0 }),
            setReadOnly: () => {},
            applyRemote: (changes) => {
              doc = applyTextChanges(doc, changes);
              onChange?.({ text: doc, remote: true });
            },
            destroy: () => {},
          }) as Partial<EditorAdapter> as EditorAdapter,
      });
      /** The reader's key in its editor. */
      const key = () => {
        const down = new Event("keydown");
        turns.add(down);
        host.dispatchEvent(down);
      };
      return { pg, key };
    };
    const rest = async () => {
      for (let i = 0; i < 20; i++) await settle();
    };
    const agree = async () => {
      await first.pg.run(undefined, { by: readerToken({ named: "label" }) });
      await rest();
    };
    return { first: first.pg, engine, make, agree, rest };
  };

  /** What the button of the question does, as the reader's press. */
  const answerYes = (pg: PlaygroundModel) =>
    askedBy.get(pg)?.again?.(readerToken({ named: "question" }) as unknown as Event);

  it.each(["key", "run", "activate"] as const)(
    "brings an output that follows the code once the reader turned to its playground, and once alone (%s, D249)",
    async (way) => {
      const its = await pageOf([
        { id: "run", title: "Output", triggers: ["run"], kinds: [] },
        { id: "lines", title: "Lines", triggers: ["change"], kinds: [] },
      ]);
      const { pg, key } = await its.make("second", { live: "all" });
      await its.agree();
      // The engine runs, so what starts from now on makes it ready no second time.
      its.engine.activate = async () => {};
      const lines = () => its.engine.produced.filter(({ output }) => output === "lines").length;
      // What asks for it again meanwhile gets nothing either.
      pg.update({ live: ["lines"] });
      await its.rest();
      expect([lines(), pg.output("lines").status]).toEqual([0, "idle"]);
      if (way === "key") key();
      else if (way === "run") await pg.run(undefined, { by: reader });
      else await pg.activate({ by: reader });
      await its.rest();
      expect([lines(), pg.output("lines").status]).toEqual([1, "ok"]);
    },
  );

  it("sends what the reader typed into a cell's fields only by their own act there or by a Run that builds on it (D249)", async () => {
    const its = await pageOf([
      {
        id: "run",
        title: "Output",
        triggers: ["run"],
        session: true,
        kinds: [],
        takes: ["stdin"],
      },
    ]);
    const cells = new Cells();
    const session = "nb";
    const { pg: cell } = await its.make("cell", { id: "cell", cells, session, inputs: true });
    const builds = await its.make("builds", { dependsOn: ["cell"], cells, session });
    await its.agree();
    const fields = await cell.feature("input");
    const sent = (text: string) => JSON.stringify(its.engine.produced).includes(text);
    const refused = { status: "failed", error: { code: "remote-consent" } };
    fields.set("run", { stdin: "typed first" });
    // The reader goes into the editor of the one that builds on it: the page's own run of that one runs no cell for it.
    builds.key();
    await its.rest();
    const { outputs } = await builds.pg.run();
    expect(outputs["run"]).toMatchObject(refused);
    expect(sent("typed first")).toBe(false);
    // Their Run takes it along, with the input as it is then.
    await builds.pg.run(undefined, { by: reader });
    expect([builds.pg.output("run").status, sent("typed first")]).toEqual(["ok", true]);
    fields.set("run", { stdin: "typed after" });
    expect((await cell.run()).outputs["run"]).toMatchObject(refused);
    expect(sent("typed after")).toBe(false);
    await cell.run(undefined, { by: reader });
    expect(sent("typed after")).toBe(true);
  });

  it.each(["nothing", "a run", "a run, but not here", "a run, and in the cell"])(
    "takes a cell along only with a Run that may run there itself, by a press that a site hands to several playgrounds (agreed to: %s, D249)",
    async (agreed) => {
      const its = await pageOf([
        {
          id: "run",
          title: "Output",
          triggers: ["run"],
          session: true,
          kinds: [],
          takes: ["stdin"],
        },
      ]);
      const nb = { cells: new Cells(), session: "nb" };
      const { pg: cell } = await its.make("cell", { id: "cell", ...nb, inputs: true });
      const { pg: builds } = await its.make("builds", { dependsOn: ["cell"], ...nb });
      const { pg: other } = await its.make("other");
      // A yes to a check alone.
      await builds.activate({ by: reader });
      await answerYes(builds);
      if (agreed.startsWith("a run, ")) (await builds.feature("remote")).decline();
      if (agreed !== "nothing") await its.agree();
      const inCell = agreed === "a run, and in the cell";
      if (inCell) {
        // The site's own run of it may go there since: that is no right of the Run of another one.
        await cell.run(undefined, { by: reader });
        cell.code = "later";
      }
      (await cell.feature("input")).set("run", { stdin: "typed" });
      await its.rest();
      const click = new Event("click");
      clicks.add(click);
      await other.run(undefined, { by: click });
      const ran = its.engine.produced.length;
      const { status, error } = (await builds.run(undefined, { by: click })).outputs["run"] ?? {};
      const sent = () => JSON.stringify([its.engine.produced, its.engine.sent]);
      if (agreed === "a run") {
        expect([status, its.engine.produced.length - ran]).toEqual(["ok", 2]);
        expect(sent()).toContain("typed");
        return;
      }
      expect([status, error?.code, its.engine.produced.length - ran]).toEqual([
        "failed",
        "remote-consent",
        0,
      ]);
      // It is the run of this one that lacks a yes: the cell shows nothing of it.
      expect(error?.message).toMatch(/^a run goes to run\.example\.org: .* has not run it$/);
      if (!inCell) {
        expect([cell.output("run").status, cell.state.remote?.status]).toEqual(["idle", "idle"]);
        expect(sent()).not.toContain('"text":"cell"');
      }
      expect(sent()).not.toContain("typed");
    },
  );

  it("runs the cells of a session in the browser, by the site's call too, after a yes to checks alone (D249)", async () => {
    const workers = [
      { id: "w", serves: ["outputs"], variants: [] },
      { id: "l", serves: ["lsp"], variants: [] },
    ];
    const outputs = [{ id: "run", title: "Output", triggers: ["run"], session: true, kinds: [] }];
    const its = await pageOf(outputs, { workers } as unknown as Partial<Manifest>, ["l"]);
    const nb = { cells: new Cells(), session: "nb" };
    await its.make("cell()", { id: "cell", ...nb });
    const { pg: builds } = await its.make("builds()", { dependsOn: ["cell"], ...nb });
    await its.first.activate({ by: readerToken({ named: "label" }) });
    await builds.activate({ by: reader });
    await its.rest();
    expect(builds.state.remote?.status).toBe("connected");
    for (const by of ["site", reader] as const) {
      const ran = its.engine.produced.length;
      await builds.run(undefined, { by });
      expect([builds.output("run").status, its.engine.produced.length > ran]).toEqual(["ok", true]);
    }
  });

  it("runs a session again by the reader's press, with the cells that its playgrounds build on (D249)", async () => {
    const its = await pageOf([
      { id: "run", title: "Output", triggers: ["run"], session: true, kinds: [] },
    ]);
    const cells = new Cells();
    const session = "nb";
    const other = await its.make("other", { cells, session });
    const { pg: cell } = await its.make("cell", { id: "cell", cells, session });
    const builds = await its.make("builds", { dependsOn: ["cell"], cells, session });
    const never = await its.make("never", { cells, session });
    const no = await its.make("no", { cells, session });
    (await no.pg.feature("remote")).decline();
    await its.agree();
    await builds.pg.run(undefined, { by: reader });
    await other.pg.run(undefined, { by: reader });
    let ran = its.engine.produced.length;
    const failed: string[] = [];
    for (const pg of [cell, builds.pg, other.pg])
      pg.addEventListener("playground-items", (event) => {
        const { status, final } = (event as CustomEvent<{ status: string; final: boolean }>).detail;
        if (final && status !== "ok") failed.push(`${pg.code} ${status}`);
      });
    // Also where they press in a playground that they never turned to, or said no in: it is the others that run.
    for (const { pg } of [other, never, no]) {
      ran = its.engine.produced.length;
      await (await pg.feature("session")).reset({ rerun: true, by: reader });
      expect([its.engine.produced.length - ran, failed], pg.code).toEqual([3, []]);
    }
    // A cell that ran with another's Run alone does not without that one: what was typed into it since stays here.
    builds.pg.dispose();
    await (await other.pg.feature("session")).reset({ rerun: true, by: reader });
    expect([its.engine.produced.length - ran, failed]).toEqual([4, []]);
  });

  it.each(["yes", "no"])(
    "runs a session again in a playground with a no only once they agree there, with what takes its text along; the rest at once (%s, D249)",
    async (answer) => {
      const its = await pageOf([
        {
          id: "run",
          title: "Output",
          triggers: ["run"],
          session: true,
          kinds: [],
          takes: ["stdin"],
        },
      ]);
      const nb = { cells: new Cells(), session: "nb" };
      const { pg: cell } = await its.make("cell", { id: "cell", ...nb, inputs: true });
      const { pg: builds } = await its.make("builds", { dependsOn: ["cell"], ...nb });
      const { pg: other } = await its.make("other", nb);
      const remote = await cell.feature("remote");
      remote.decline();
      await its.agree();
      await builds.run(undefined, { by: reader });
      await other.run(undefined, { by: reader });
      (await cell.feature("input")).set("run", { stdin: "typed since" });
      const ran = its.engine.produced.length;
      const now = () => {
        const { status, asks } = cell.state.remote ?? {};
        return [its.engine.produced.length - ran, status, asks];
      };
      const sent = () => JSON.stringify(its.engine.produced).includes("typed since");
      await (await cell.feature("session")).reset({ rerun: true, by: reader });
      expect([now(), sent()]).toEqual([[1, "consent", 1], false]);
      if (answer === "yes") {
        await answerYes(cell);
        expect([now(), sent()]).toEqual([[3, "connected", undefined], true]);
        return;
      }
      remote.decline();
      await its.rest();
      expect([now(), sent()]).toEqual([[1, "consent", 1], false]);
      // Their own Run of the one that builds on it takes it along, as ever.
      await builds.run(undefined, { by: reader });
      expect([now(), sent()]).toEqual([[3, "consent", 1], true]);
    },
  );

  it("sends nothing of the others where a session runs again in the browser and only the language server is there (D249)", async () => {
    const workers = [
      { id: "w", serves: ["outputs"], variants: [] },
      { id: "l", serves: ["lsp"], variants: [] },
    ];
    const outputs = [{ id: "run", title: "Output", triggers: ["run"], session: true, kinds: [] }];
    const its = await pageOf(outputs, { workers } as unknown as Partial<Manifest>, ["l"]);
    const nb = { cells: new Cells(), session: "nb" };
    await its.make("cell()", { id: "cell", ...nb });
    const { pg: builds } = await its.make("builds()", { dependsOn: ["cell"], ...nb });
    const { pg: other } = await its.make("other()", nb);
    // Before anybody agreed: the reader turned to none of them.
    await builds.run(undefined, { by: reader });
    await other.run(undefined, { by: reader });
    await its.first.activate({ by: readerToken({ named: "label" }) });
    await its.rest();
    const ran = its.engine.produced.length;
    await (await other.feature("session")).reset({ rerun: true, by: reader });
    await its.rest();
    expect(its.engine.produced.length - ran).toBe(3);
    const went = (text: string) => its.engine.sent.join().includes(text);
    expect(["other()", "cell()", "builds()"].map(went)).toEqual([true, false, false]);
  });

  it("sends nothing of a playground whose question was answered with no, until the reader agrees there (D249)", async () => {
    const its = await pageOf([
      { id: "run", title: "Output", triggers: ["run"], session: true, kinds: [] },
    ]);
    const nb = { cells: new Cells(), session: "nb" };
    const { pg, key } = await its.make("second", { id: "second", ...nb });
    const { pg: builds } = await its.make("builds", { dependsOn: ["second"], ...nb });
    const sent = () => JSON.stringify([its.engine.sent, its.engine.produced]).includes("second");
    await pg.run(undefined, { by: reader });
    expect(pg.state.remote).toMatchObject({ status: "consent", asks: 1 });
    const { decline } = await pg.feature("remote");
    decline();
    const declined = { status: "consent", asks: 1, declined: true, namesHost: true };
    expect(pg.state.remote).toMatchObject(declined);
    await its.agree();
    key();
    await its.rest();
    expect(pg.state.remote).toMatchObject(declined);
    // Their next press is asked about again; the one that names the host agrees.
    await pg.run(undefined, { by: reader });
    expect(pg.state.remote).toMatchObject({ status: "consent", asks: 2 });
    expect(pg.state.remote).not.toHaveProperty("declined");
    expect(sent()).toBe(false);
    // So it is where the Run of a playground that builds on this one took its text along: that is no yes here.
    decline();
    await builds.run(undefined, { by: reader });
    expect(pg.output("run").status).toBe("ok");
    expect(pg.state.remote).toMatchObject({ ...declined, asks: 2 });
    const ran = its.engine.produced.length;
    await pg.run(undefined, { by: reader });
    expect(pg.state.remote).toMatchObject({ status: "consent", asks: 3 });
    expect(pg.state.remote).not.toHaveProperty("declined");
    expect(its.engine.produced).toHaveLength(ran);
    await pg.run(undefined, { by: readerToken({ named: "label" }) });
    expect(pg.state.remote?.status).toBe("connected");
    expect(its.engine.produced).toHaveLength(ran + 1);
  });

  it("counts a press for the runs that began by it while it was new, however late they are sent, and for no later one (D249)", async () => {
    const its = await pageOf([
      { id: "run", title: "Output", triggers: ["run"], session: true, kinds: [] },
    ]);
    const cells = new Cells();
    const session = "nb";
    const slow = await its.make("slow", { cells, session });
    const { pg: cell } = await its.make("cell", { id: "cell", cells, session });
    const { pg: builds } = await its.make("builds", { dependsOn: ["cell"], cells, session });
    await its.agree();
    const click = () => {
      const event = new Event("click");
      clicks.add(event);
      return event;
    };
    const first = click();
    await slow.pg.run(undefined, { by: reader });
    await builds.run(undefined, { by: first });
    expect(cell.output("run").status).toBe("ok");
    // The press is over: the page's own run by it is the page's.
    clicks.delete(first);
    cell.code = "typed since";
    const { outputs } = await builds.run(undefined, { by: first });
    expect(outputs["run"]?.error?.code).toBe("remote-consent");
    expect(JSON.stringify(its.engine.produced)).not.toContain("typed since");
    // Reset and run again where a cell only went along: the cell before it takes longer than a press counts.
    await builds.run(undefined, { by: reader });
    const plain = its.engine.handler;
    let ended: string[] = [];
    for (const pg of [slow.pg, cell, builds])
      pg.addEventListener("playground-items", (event) => {
        const { status, final, run } = (
          event as CustomEvent<{ status: string; final: boolean; run?: { by: string } }>
        ).detail;
        if (final) ended.push(`${pg.code} ${run?.by} ${status}`);
      });
    const rerun = async (pg: PlaygroundModel) => {
      const again = click();
      its.engine.handler = (...given) => {
        clicks.delete(again);
        return plain(...given);
      };
      ended = [];
      await (await pg.feature("session")).reset({ rerun: true, by: again });
      return ended;
    };
    // It counts too for the cells that the playground of the press builds on.
    expect(await rerun(builds)).toEqual([
      "slow site ok",
      "typed since site ok",
      "builds reader ok",
    ]);
    expect(await rerun(cell)).toEqual(["slow site ok", "typed since reader ok", "builds site ok"]);
  });

  it("holds the outputs that follow a cell's code back where a Run took the cell along, until the reader turns to it (D249)", async () => {
    const its = await pageOf([
      { id: "run", title: "Output", triggers: ["run"], session: true, kinds: [] },
      { id: "lines", title: "Lines", triggers: ["change"], kinds: [] },
    ]);
    const cells = new Cells();
    const session = "nb";
    const { pg, key } = await its.make("cell", { id: "cell", cells, session });
    const builds = await its.make("builds", { dependsOn: ["cell"], cells, session });
    await its.agree();
    its.engine.activate = async () => {};
    await builds.pg.run(undefined, { by: reader });
    expect(pg.output("run").status).toBe("ok");
    pg.update({ live: "all" });
    await its.rest();
    expect(pg.output("lines").status).toBe("idle");
    key();
    await its.rest();
    expect(pg.output("lines").status).toBe("ok");
  });

  it("lets a later cell of a session read an earlier one once the reader turned to that (D201, D249)", async () => {
    const its = await pageOf([
      { id: "run", title: "Output", triggers: ["run"], session: true, kinds: [] },
    ]);
    const cells = new Cells();
    const earlier = await its.make("def one", { cells, session: "nb" });
    const later = await its.make("use one", { cells, session: "nb" });
    await its.agree();
    await later.pg.run(undefined, { by: reader });
    const told = () => its.engine.sent.filter((text) => /def one[^"]*use one/.test(text)).length;
    expect(told()).toBe(0);
    earlier.key();
    await vi.waitFor(() => expect(told()).toBeGreaterThan(0));
  });

  it.each(["no remote", "each turned to", "all but the last taken along"])(
    "composes the document of a session's cell with work that grows by its cells alone (%s, D249)",
    async (how) => {
      const its = await pageOf([
        { id: "run", title: "Output", triggers: ["run"], session: true, kinds: [] },
      ]);
      if (how === "no remote") {
        its.engine.remote = undefined;
        its.engine.remoteWorkers = [];
      }
      const cells = new Cells();
      // A question that composes the earlier cells' documents again takes four times as long for each cell: seven tell.
      const count = 7;
      let composed = 0;
      const all: PlaygroundModel[] = [];
      for (let i = 0; i < count; i++) {
        const id = `c${i}`;
        const dependsOn =
          how === "all but the last taken along" && i === count - 1
            ? all.map((_, n) => `c${n}`)
            : [];
        const { pg } = await its.make(`def ${id}`, { id, cells, session: "nb", dependsOn });
        pg.use({
          name: "test.counts",
          install: (host: FeatureHost) => {
            // A part of nothing, asked for each time that this cell's document is composed.
            host.document.contribute(() => {
              composed++;
              return undefined;
            });
          },
        });
        all.push(pg);
      }
      if (how !== "no remote") await its.agree();
      const last = all.at(-1) as PlaygroundModel;
      if (how === "each turned to") for (const pg of all) await pg.run(undefined, { by: reader });
      else await last.run(undefined, { by: reader });
      await its.rest();
      composed = 0;
      await last.run(undefined, { by: reader });
      await its.rest();
      expect(last.output("run").status).toBe("ok");
      expect(composed).toBeGreaterThan(0);
      expect(composed).toBeLessThan(count * 500);
    },
  );

  it("never takes it from the site's call or a press that names nothing: remote-consent, and the engine stays off", async () => {
    const { pg, engine, allowed } = await withRemote();
    const { outputs } = await pg.run(undefined);
    expect(outputs["run"]?.error?.code).toBe("remote-consent");
    const pressed = await pg.run(undefined, { by: reader });
    expect(pressed.outputs).toEqual({});
    expect(allowed()).toBe(0);
    expect(engine.activations).toHaveLength(0);
  });

  it("an autorun sends the page's own and is no agreement: what the reader typed, chose or selected waits for their press (D123)", async () => {
    const taking = [
      {
        id: "run",
        title: "Output",
        triggers: ["run"],
        takes: ["stdin", "argv"],
        needs: "selection",
        options: [
          { id: "mode", title: "Mode", values: ["a", "b"].map((id) => ({ id, title: id })) },
        ],
      },
      { id: "lines", title: "Lines", triggers: ["change"], takes: ["stdin"] },
    ] as unknown as OutputDecl[];
    const { pg, engine } = await withRemote(
      { inputs: true, stdin: "page input" },
      ["w"],
      manifest({ outputs: taking }),
    );
    // The reader selects in the editor and fills the fields while the block waits for its turn.
    await pg.attach(new EventTarget() as HTMLElement, {
      editor: ({ doc }) =>
        ({
          text: () => doc,
          selection: () => ({ from: 0, to: 3 }),
          applyRemote: () => {},
          destroy: () => {},
        }) as Partial<EditorAdapter> as EditorAdapter,
    });
    const input = await pg.feature("input");
    // What is typed is for both outputs.
    input.set("run", { stdin: "typed", options: { mode: "b" } });
    await pg.run(undefined, { by: mintAutorun(), stdin: "page input", argv: [] });
    expect(engine.produced).toHaveLength(1);
    expect(engine.produced[0]).toMatchObject({ output: "run", stdin: "page input", argv: [] });
    for (const theirs of ["options", "range"])
      expect(engine.produced[0]).not.toHaveProperty(theirs);
    expect(pg.state.remote).toMatchObject({ namesHost: true, status: "consent" });

    // An output that follows the code, and an item's button, send nothing after it.
    pg.update({ live: "all" });
    for (let i = 0; i < 10; i++) await settle();
    const pressed = await pg.act({
      output: "run",
      item: "an-item",
      action: "an-action",
      by: reader,
    });
    expect(pressed.outputs).toEqual({});
    expect([engine.produced.length, engine.actions.length]).toEqual([1, 0]);
    expect(pg.state.remote).toMatchObject({ status: "consent", asks: 1 });

    // The reader's press through an element that names the host agrees: then theirs goes.
    await pg.run("run", { by: readerToken({ named: "label" }) });
    expect(engine.produced.findLast((p) => p.output === "run")).toMatchObject({
      stdin: "typed",
      options: { mode: "b" },
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } },
    });
  });

  it("does again what it held back once the reader agrees: an item's action, or its output where the code is another (D174)", async () => {
    for (const edited of [false, true]) {
      const { pg, engine } = await withRemote();
      // The page's own text needs no agreement (D123); the button in its output does.
      await pg.run(undefined, { by: mintAutorun() });
      const before = engine.produced.length;
      await pg.act({
        output: "run",
        item: "an-item",
        action: "an-action",
        args: { n: 1 },
        by: reader,
      });
      expect(engine.actions).toEqual([]);
      if (edited) pg.code = "other";
      await askedBy.get(pg)?.again?.(readerToken({ named: "question" }) as unknown as Event);
      expect(engine.actions).toHaveLength(edited ? 0 : 1);
      expect(engine.produced.slice(before).map((p) => p.output)).toEqual(edited ? ["run"] : []);
    }
  });

  it("asks about the check where a press that runs nothing raised the question, and about the Run at the next Run (D249)", async () => {
    const { pg, engine } = await withRemote();
    await pg.activate({ by: reader });
    expect(pg.state.remote).toMatchObject({ status: "consent", asks: 1, check: true });
    await pg.run(undefined, { by: reader });
    expect(pg.state.remote).toMatchObject({ status: "consent", asks: 2 });
    expect(pg.state.remote).not.toHaveProperty("check");
    await pg.activate({ by: reader });
    await askedBy.get(pg)?.again?.(readerToken({ named: "question" }) as unknown as Event);
    // They agreed to a check: the button still says where their first Run goes, and one that does not asks.
    const checked = { status: "connected", namesHost: true };
    expect(pg.state.remote).toMatchObject(checked);
    expect((await pg.run()).outputs["run"]?.error?.code).toBe("remote-consent");
    expect(engine.produced).toEqual([]);
    const { decline } = await pg.feature("remote");
    for (const asks of [4, 5]) {
      await pg.run(undefined, { by: reader });
      expect(pg.state.remote).toMatchObject({ status: "consent", asks, namesHost: true });
      expect(pg.state.remote).not.toHaveProperty("check");
      if (asks === 5) break;
      // A no to the run leaves the check as it is.
      decline();
      expect(pg.state.remote).toMatchObject(checked);
    }
    expect(engine.produced).toEqual([]);
    // What the question's button does for the playground's own Run.
    await pg.run(undefined, { by: readerToken({ named: "question" }) });
    expect(engine.produced.map((given) => given.output)).toContain("run");
    expect(pg.state.remote).toMatchObject({ status: "connected" });
    expect(pg.state.remote).not.toHaveProperty("namesHost");
    // Only Run's worker is there: no question is about a check.
    const workers = [
      { id: "run", serves: ["outputs"], variants: [] },
      { id: "check", serves: ["lsp"], variants: [] },
    ];
    const apart = await withRemote(
      {},
      ["run"],
      manifest({ workers } as unknown as Partial<Manifest>),
    );
    const activated = apart.pg.activate({ by: reader });
    await expect(activated).rejects.toMatchObject({ code: "remote-consent" });
    expect(apart.pg.state.remote).toMatchObject({ status: "consent" });
    expect(apart.pg.state.remote).not.toHaveProperty("check");
  });

  it("runs nothing by a yes to a check: what follows the code waits for the first Run there (D249)", async () => {
    const lines = {
      id: "lines",
      title: "Lines",
      triggers: ["change"],
      kinds: [],
      takes: ["stdin"],
    };
    const its = await pageOf([{ id: "run", title: "Output", triggers: ["run"], kinds: [] }, lines]);
    const live = { live: "all", inputs: true } as const;
    const { pg } = await its.make("second", live);
    const { pg: third, key } = await its.make("third", live);
    (await pg.feature("input")).set("lines", { stdin: "typed" });
    await pg.activate({ by: reader });
    await answerYes(pg);
    its.engine.activate = async () => {};
    // Nor where they go into an editor since: they have agreed to checks alone.
    key();
    await its.rest();
    expect(its.engine.sent.join()).toMatch(/second.*third/);
    expect(its.engine.produced).toEqual([]);
    const ran = () => its.engine.produced.map(({ output }) => output);
    // Another playground's Run asks too, and sends nothing of its own after a no.
    const { pg: other } = await its.make("fourth", live);
    await other.run(undefined, { by: reader });
    expect(other.state.remote).toMatchObject({ status: "consent", asks: 1 });
    (await other.feature("remote")).decline();
    await its.rest();
    expect(other.state.remote).toMatchObject({ status: "consent", declined: true });
    expect([its.engine.sent.join().includes("fourth"), ran()]).toEqual([false, []]);
    // The press of a button that names the host is the yes.
    await pg.run(undefined, { by: readerToken({ named: "label" }) });
    await its.rest();
    expect(ran()).toEqual(["run", "lines"]);
    expect([pg, third].map((one) => one.state.remote?.namesHost)).toEqual([undefined, true]);

    // A language with nothing to run has no such Run: its question is about running, and the yes covers them.
    const only = await pageOf([lines]);
    const { pg: checks } = await only.make("checks", live);
    await checks.activate({ by: reader });
    expect(checks.state.remote).toMatchObject({ status: "consent", asks: 1 });
    expect(checks.state.remote).not.toHaveProperty("check");
    await answerYes(checks);
    await only.rest();
    expect(only.engine.produced.map(({ output }) => output)).toEqual(["lines"]);
  });

  it("takes no Run in the browser for the first one there, should Run's worker move to the remote (D249)", async () => {
    const workers = [
      { id: "w", serves: ["outputs"], variants: [{ runtime: "js" }] },
      { id: "l", serves: ["lsp"], variants: [] },
    ];
    const declared = [
      { id: "run", title: "Output", triggers: ["run"], kinds: [] },
      { id: "lines", title: "Lines", triggers: ["change"], kinds: [] },
      { id: "goals", title: "Goals", triggers: ["demand"], follow: "cursor", kinds: [] },
    ];
    const its = await pageOf(declared, { workers } as unknown as Partial<Manifest>, ["l"]);
    const { pg } = await its.make("second");
    await pg.activate({ by: reader });
    await answerYes(pg);
    await its.rest();
    await pg.run(["run", "goals"], { by: reader });
    await its.rest();
    const ran = its.engine.produced.length;
    expect(ran).toBe(2);
    its.engine.remoteWorkers = ["w", "l"];
    its.engine.activate = async () => {};
    pg.update({ live: "all" });
    // Nor does the cursor bring its output there: no step showed its place.
    (await pg.feature("follow")).hold(1);
    await its.rest();
    expect(pg.state.remote).toMatchObject({ namesHost: true });
    await pg.run(undefined, { by: reader });
    await its.rest();
    expect(its.engine.produced).toHaveLength(ran);
    expect(pg.state.remote).toMatchObject({ status: "consent", asks: 2 });
    expect(pg.state.remote).not.toHaveProperty("check");
  });

  it("shows by a yes to a check what follows the cursor alone, after a step, with nothing the reader typed (D249)", async () => {
    const takes = ["stdin"];
    const its = await pageOf([
      { id: "run", title: "Output", triggers: ["run"], kinds: [], takes },
      { id: "goals", title: "Goals", triggers: ["demand"], follow: "cursor", kinds: [], takes },
    ]);
    const { pg } = await its.make("second", { inputs: true });
    await pg.run("goals", { by: mintAutorun() });
    const fields = await pg.feature("input");
    for (const id of ["run", "goals"]) fields.set(id, { stdin: "typed" });
    await pg.activate({ by: reader });
    await answerYes(pg);
    its.engine.activate = async () => {};
    const ran = () => its.engine.produced.slice(1).map(({ output, stdin }) => [output, stdin]);
    (await pg.feature("follow")).hold(1);
    await its.rest();
    expect(ran()).toEqual([]);
    let port: CorePort | undefined;
    pg.use(
      coreFeature({
        name: "probe" as never,
        install: (_, core) => {
          port = core;
          return {} as never;
        },
      }),
    );
    for (const id of ["run", "goals"]) await pg.run(id, { by: port?.shows() ?? "site" });
    expect(ran()).toEqual([["goals", undefined]]);
    // From the first Run on they go with it.
    await pg.run("run", { by: readerToken({ named: "label" }) });
    await pg.run("goals", { by: port?.shows() ?? "site" });
    expect(ran().slice(1)).toEqual([
      ["run", "typed"],
      ["goals", "typed"],
    ]);
  });

  it.each(["a yes to a check", "nothing"])(
    "runs nothing of a playground where the reader said no to the run, after %s, by a yes to one in another (D249)",
    async (first) => {
      const its = await pageOf([
        {
          id: "run",
          title: "Output",
          triggers: ["run"],
          session: true,
          kinds: [],
          takes: ["stdin"],
        },
        { id: "lines", title: "Lines", triggers: ["change"], kinds: [] },
      ]);
      const nb = { cells: new Cells(), session: "nb" };
      const { pg: cell, key } = await its.make("cell", { ...nb, inputs: true, live: "all" });
      const { pg: other } = await its.make("other", nb);
      await cell.run(undefined, { by: mintAutorun() });
      const checked = first !== "nothing";
      if (checked) {
        await cell.activate({ by: reader });
        await answerYes(cell);
      }
      its.engine.activate = async () => {};
      await cell.run(undefined, { by: reader });
      const asks = cell.state.remote?.asks ?? 0;
      expect(cell.state.remote).toMatchObject({ status: "consent" });
      (await cell.feature("remote")).decline();
      (await cell.feature("input")).set("run", { stdin: "typed since" });
      await other.run(undefined, { by: readerToken({ named: "label" }) });
      key();
      const heard: string[] = [];
      cell.addEventListener("playground-items", () => heard.push("ran"));
      const ran = its.engine.produced.length;
      // "Run all again" there runs that one alone.
      await (await other.feature("session")).reset({ rerun: true, by: reader });
      await its.rest();
      expect([its.engine.produced.length - ran, heard]).toEqual([1, []]);
      expect(cell.state.remote?.status).toBe(checked ? "connected" : "consent");
      // A press here that does not name the host asks again; the question's button is the yes.
      await cell.run(undefined, { by: reader });
      await its.rest();
      expect(cell.state.remote).toMatchObject({ status: "consent", asks: asks + 1 });
      expect(JSON.stringify(its.engine.produced)).not.toContain("typed since");
      await cell.run(undefined, { by: readerToken({ named: "question" }) });
      expect(JSON.stringify(its.engine.produced)).toContain("typed since");
      expect(cell.state.remote).not.toHaveProperty("namesHost");
    },
  );

  it("asks at a press of Activate that came before the package (D249)", async () => {
    const r = rig();
    r.engine.remote = { name: "run", host: "run.example.org" };
    r.engine.remoteWorkers = ["w"];
    await r.pg.activate({ by: reader });
    expect(r.pg.state.remote).toMatchObject({ status: "consent", asks: 1, check: true });
  });

  it("asks at a step where only Run's worker is there, and takes no call of the site's for a press held back (D249)", async () => {
    const workers = [
      { id: "w", serves: ["outputs"], variants: [{ runtime: "js", features: ["steps"] }] },
      { id: "l", serves: ["lsp"], variants: [] },
    ];
    const outputs = [{ id: "run", title: "Output", triggers: ["run"], session: true, kinds: [] }];
    const its = await pageOf(outputs, { workers } as unknown as Partial<Manifest>);
    its.engine.negotiated = { host: [], worker: ["steps"] };
    const steps = () => its.engine.sent.filter((text) => text.includes("playground/step")).length;
    const nb = { cells: new Cells(), session: "nb" };
    const { pg } = await its.make("second", { id: "cell", ...nb });
    const { pg: builds } = await its.make("builds", { dependsOn: ["cell"], ...nb });
    const { step } = await pg.feature("steps");
    await step("next", { by: reader });
    expect(pg.state.remote).toMatchObject({ status: "consent", asks: 1, check: true });
    await its.agree();
    await builds.run(undefined, { by: reader });
    // Its program asked the page for something: who asked last was the site.
    askedBy.set(pg, { by: "site" });
    // No worker answers the test.
    void step("next").catch(() => {});
    await vi.waitFor(() => expect(steps()).toBe(1));
    void step("next", { by: reader }).catch(() => {});
    await vi.waitFor(() => expect(steps()).toBe(2));
    expect(pg.state.remote).toMatchObject({ namesHost: true });
    // Nor does the site step a text there that an autorun alone sent (D123).
    const { pg: auto } = await its.make("auto");
    const before = its.engine.produced.length;
    await auto.run(undefined, { by: mintAutorun() });
    expect(its.engine.produced).toHaveLength(before + 1);
    const stepped = (await auto.feature("steps")).step("next");
    await expect(stepped).rejects.toMatchObject({ code: "remote-consent" });
    expect(steps()).toBe(2);
  });

  it.each(["a language that runs", "one that only checks"])(
    "agrees to the foreign text that is there by the question's button, once, before any Run of it (%s, D249)",
    async (kind) => {
      const runs = kind === "a language that runs";
      const checker = {
        outputs: [],
        workers: [{ id: "w", serves: ["lsp"], variants: [] }],
      } as unknown as Partial<Manifest>;
      const m = manifest(runs ? {} : checker);
      const engines = [new FakeEngine(), new FakeEngine()] as const;
      const [page, theirs] = engines.map((engine) => {
        engine.remote = { name: "run", host: "run.example.org" };
        engine.remoteWorkers = ["w"];
        return fakeLanguage({ manifest: m, engine }) as { allowRemote(hash?: string): void };
      }) as [unknown, { allowRemote(hash?: string): void }];
      // As in the registry of foreign code: a yes to no text is none.
      const allow = theirs.allowRemote;
      theirs.allowRemote = (hash) => hash !== undefined && allow(hash);
      const scope = `rig-${++rigs}`;
      const inner = fakeRegistry(async () => theirs);
      fakes.registries.set(
        scope,
        fakeRegistry(
          async () => page,
          () => inner,
        ),
      );
      const pg = createPlayground({ language: "toy", code: "let x = 1", scope });
      await pg.ready;
      pg.loadText("theirs", { provenance: "foreign" });
      // At once, while it moves to the engine of foreign code.
      await pg.activate({ by: reader });
      expect(pg.state.remote).toMatchObject({ status: "consent", asks: 1, check: true });
      await answerYes(pg);
      expect(pg.state.remote).toMatchObject({ status: "connected" });
      expect(engines.map(({ sent }) => sent.join().includes("theirs"))).toEqual([false, true]);
      if (!runs) return;
      // The yes was to a check: the button names the host until they run this text.
      expect(pg.state.remote).toMatchObject({ namesHost: true });
      expect(engines[1].produced).toEqual([]);
      await pg.run("run", { by: reader });
      expect(pg.state.remote).toMatchObject({ status: "consent", asks: 2 });
      expect(engines[1].produced).toEqual([]);
      await pg.run("run", { by: readerToken({ named: "label" }) });
      expect(engines[1].produced).toHaveLength(1);
      expect(pg.state.remote).not.toHaveProperty("namesHost");
    },
  );

  it("asks for foreign text, and takes the agreement only from the question's own button, for that text", async () => {
    const r = rig();
    r.engine.remote = { name: "run", host: "run.example.org" };
    r.engine.remoteWorkers = ["w"];
    await r.pg.ready;
    r.pg.applyChanges([{ from: 0, to: 0, insert: "a" }]);
    expect(r.pg.provenance).toBe("foreign");
    // A label that names the host agrees for the page's own text, never for foreign text.
    await r.pg.run(undefined, { by: readerToken({ named: "label" }) });
    expect(r.pg.state.remote).toMatchObject({ status: "consent", asks: 1 });
    expect(r.engine.activations).toHaveLength(0);
    // The question's button agrees, for this text.
    await r.pg.run(undefined, { by: readerToken({ named: "question" }) });
    expect(r.engine.activations).toHaveLength(1);
    expect(r.pg.state.remote?.status).not.toBe("consent");
    // Replaced foreign text asks again.
    r.pg.applyChanges([{ from: 0, to: 0, insert: "b" }]);
    expect(r.pg.state.remote?.status).toBe("consent");
  });

  it("takes the agreement to a foreign text for the files told with it too (D179)", async () => {
    const files = [{ name: "lib.toy", text: "lib()" }];
    const r = rig({ files });
    r.engine.remote = { name: "run", host: "run.example.org" };
    r.engine.remoteWorkers = ["w"];
    await r.pg.ready;
    r.pg.applyChanges([{ from: 0, to: 0, insert: "q" }]);
    await r.pg.run("run", { by: readerToken({ named: "label" }) });
    expect(r.pg.state.remote).toMatchObject({ status: "consent", asks: 1 });
    expect(r.engine.sent.join()).not.toContain("lib()");
    await r.pg.run("run", { by: readerToken({ named: "question" }) });
    expect(r.pg.output("run").status).toBe("ok");
    expect(r.engine.sent.join()).toContain("lib()");
    // Another file is asked for again, and neither it nor the text beside it goes before the answer.
    const told = r.engine.sent.length;
    r.pg.update({ files: [{ name: "lib.toy", text: "other()" }] });
    await r.pg.run("run", { by: reader });
    expect(r.pg.state.remote).toMatchObject({ status: "consent", asks: 2 });
    expect([r.engine.sent.length, r.engine.produced.length]).toEqual([told, 1]);
    // An autorun's text goes with the page's files, before its run (D123), and with no later one.
    const auto = await withRemote({ files });
    await auto.pg.run("run", { by: mintAutorun() });
    expect(auto.engine.produced).toHaveLength(1);
    expect(auto.engine.sent.join()).toMatch(/"lib\(\)".*didOpen/);
    auto.pg.update({ files: [{ name: "lib.toy", text: "other()" }] });
    auto.pg.update({ live: "all" });
    for (let i = 0; i < 10; i++) await settle();
    await auto.pg.run("run", { by: "site" });
    expect(auto.engine.sent.join()).not.toContain("other()");
    expect(auto.engine.produced).toHaveLength(1);
    expect(auto.pg.state.remote).toMatchObject({ status: "consent" });
  });

  it("names an element as the question's button only by the caller's own key", async () => {
    const r = rig();
    r.engine.remote = { name: "run", host: "run.example.org" };
    r.engine.remoteWorkers = ["w"];
    await r.pg.ready;
    questions.length = 0;
    Object.assign(Object.prototype, { question: true });
    try {
      // The framework's Run names the host with no options (view/controls.ts).
      const off = (await r.pg.feature("remote")).nameRemoteHost({} as Element);
      await vi.waitFor(() => expect(questions).toEqual([false]));
      off();
    } finally {
      Reflect.deleteProperty(Object.prototype, "question");
    }
  });

  it("an engine with no worker on the remote is unused: no consent, no notice", async () => {
    const { pg, engine } = await withRemote({}, []);
    expect(pg.state.remote?.status).toBe("unused");
    await pg.run(undefined, { by: reader });
    expect(engine.activations).toHaveLength(1);
  });

  it("a playground without a remote has no remote state; a remote attribute that is not a name is remote-unknown", async () => {
    const plain = rig();
    await plain.pg.ready;
    expect(plain.pg.state.remote).toBeUndefined();
    const url = rig({ remote: "wss://evil.example/" });
    await url.pg.ready;
    expect(url.pg.state.error?.code).toBe("remote-unknown");
    const { outputs } = await url.pg.run();
    expect(outputs["run"]?.error?.code).toBe("remote-unknown");
    expect(url.engine.activations).toHaveLength(0);
    const off = rig({ remote: "off" });
    await off.pg.ready;
    expect(off.pg.state.error).toBeUndefined();
  });
});

describe("a site's features (D124)", () => {
  it("installs those whose when says yes, and says so when one is not what it promised", async () => {
    const installed: string[] = [];
    const feature = (name: string) => ({
      name,
      install() {
        installed.push(name);
        return {};
      },
    });
    configure({
      features: {
        "acme.yes": {
          when: { option: (d) => d.language === "toy" && d.attributes.get("data-acme") === "on" },
          load: async () => ({ default: feature("acme.yes") }),
        },
        "acme.no": {
          when: { option: () => false },
          load: async () => ({ default: feature("acme.no") }),
        },
        "acme.named": {
          when: { option: () => true },
          load: async () => ({ feature: feature("other.name") }),
        },
      },
    });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { pg } = rig({
      element: { getAttributeNames: () => ["data-acme"], getAttribute: () => "on" },
    });
    await pg.ready;
    await settle();
    expect(installed).toEqual(["acme.yes"]);
    expect(errors).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringMatching(/^the feature "acme.named" did not load/),
      }),
    );
    errors.mockRestore();
    // Without the attribute the first is not used either.
    const other = rig();
    await other.pg.ready;
    await settle();
    expect(installed).toEqual(["acme.yes"]);
  });
});
