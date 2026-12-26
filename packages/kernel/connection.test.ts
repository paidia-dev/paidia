/**
 * A connection (D111): admission inside its paths, the rows it takes (D133), a document's own
 * sync, and nothing of the engine on the object itself.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ErrorCodes,
  fileKey,
  type Manifest,
  type Message,
  METHOD,
  notification,
  PlaygroundError,
  success,
} from "../protocol/index.ts";
import { object, type Schema, string } from "../protocol/schema.ts";
import { fakeLanguage, fakeRegistry } from "../core/kernel-fake.ts";
import { admissionKey, mintAutorun, type Why, type WhyDocument } from "./admit.ts";
import { configure } from "./config.ts";
import type { Engine, EngineState } from "./engine.ts";
import { EngineHandle } from "./engine/handle.ts";
import { open } from "./connection.ts";
import { readerToken } from "./node.ts";
import type * as Reader from "./reader.ts";
import { RpcError, Timeout } from "./rpc.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
/** What each registry was asked for: base, scope, remote and variants. */
const asked = vi.hoisted(() => [] as unknown[][]);
vi.mock("./registry.ts", () => ({
  registry: (base: unknown, scope: string, remote: unknown, variants: unknown) => {
    asked.push([base, scope, remote, variants]);
    return fakes.get(scope);
  },
}));
/** Whether each element named as a remote's host was named as the question's button. */
const questions = vi.hoisted(() => [] as boolean[]);
/** Presses a test made, by their event: the stamp is the test's. */
const presses = vi.hoisted(() => new Map<object, Reader.Press>());
/** What a press's inspection and the engine's code did, in order. */
const order = vi.hoisted(() => [] as string[]);
/** The engine's code, while it loads: the test settles it. */
const loading = vi.hoisted(() => [] as ((code: unknown) => void)[]);
vi.mock("./engine/load.ts", () => ({
  ENGINE_CODE: {
    load: () => {
      order.push("load");
      return new Promise((resolve) => loading.push(resolve));
    },
  },
  prepareEngine: () => {},
}));
vi.mock("./reader.ts", async (original) => {
  const real = await original<typeof Reader>();
  return {
    ...real,
    inspect: (by: unknown, now?: number) => {
      order.push("inspect");
      return presses.get(by as object) ?? real.inspect(by, now);
    },
    nameHost: (element: Element, host: string, question?: boolean) => {
      questions.push(question === true);
      return real.nameHost(element, host, question);
    },
  };
});

afterEach(() => configure({ sandbox: { network: [] } }));

class FakeEngine {
  state: EngineState = { kind: "idle" };
  readonly sent: string[] = [];
  readonly produced: unknown[] = [];
  readonly listeners = new Set<(s: EngineState) => void>();
  readonly download = { variant: 0, runtime: "wasm", bytes: 1 };
  readonly negotiated = { host: [], worker: [] };
  readonly remoteWorkers: string[] = [];
  readonly remote = undefined;
  readonly heard = new Set<(text: string) => void>();
  readonly channel = {
    send: (text: string) => this.sent.push(text),
    subscribe: (h: (text: string) => void) => this.heard.add(h),
    unsubscribe: (h: (text: string) => void) => this.heard.delete(h),
  };
  handler: () => Promise<unknown> = async () => ({ status: "ok", items: [] });
  activations = 0;
  onState(h: (s: EngineState) => void) {
    this.listeners.add(h);
    return () => this.listeners.delete(h);
  }
  async activate() {
    this.activations++;
    this.state = { kind: "ready", variant: 0 };
    for (const h of this.listeners) h(this.state);
  }
  /** The text the workers hold of the document. */
  held: string | undefined;
  text(_uri: string): string | undefined {
    return this.held;
  }
  /** What was sent, parsed; and a message from the workers. */
  get told() {
    return this.sent.map((text) => JSON.parse(text) as Message & { id: string });
  }
  says(message: Message) {
    for (const h of this.heard) h(JSON.stringify(message));
  }
  async produce(params: unknown) {
    this.produced.push(params);
    return this.handler();
  }
  async action(params: unknown) {
    this.produced.push(params);
    return { status: "ok", items: [] };
  }
  release() {}
  async reset() {}
  close() {
    this.state = { kind: "idle" };
    for (const h of this.listeners) h(this.state);
  }
}

const manifest = {
  manifest: 1,
  id: "toy",
  name: "Toy",
  version: "1",
  aliases: [],
  extensions: [".toy"],
  grammar: { scopeName: "source.toy", path: "g.json" },
  workers: [{ id: "w", serves: ["lsp", "outputs"], variants: [] }],
  outputs: [{ id: "run", title: "Output", triggers: ["run"] }],
  examples: [],
  license: "MIT",
} as unknown as Manifest;

let scopes = 0;
async function connection(trust?: "site" | "foreign") {
  const engines: FakeEngine[] = [];
  const make = (): ReturnType<typeof fakeRegistry> => {
    const engine = new FakeEngine();
    engines.push(engine);
    const language = fakeLanguage({ manifest, engine });
    return fakeRegistry(async () => language, make);
  };
  const scope = `c-${++scopes}`;
  fakes.set(scope, make());
  const conn = await open("toy", {
    scope,
    uri: (m) => `playground:///1/main${m.extensions[0]}`,
    ...(trust ? { trust } : {}),
  });
  // A foreign document's engine is the one made last, in a registry of its own.
  return { conn, engine: engines.at(-1) as FakeEngine, engines, scope };
}

const doc = (over: Partial<WhyDocument> = {}): WhyDocument => ({
  provenance: "site",
  since: 0,
  text: "a()",
  ...over,
});
const reader = readerToken();
const why = (by: Why["by"], over: Partial<WhyDocument> = {}): Why => ({ by, document: doc(over) });
const asks = (by: Why["by"], over: Partial<WhyDocument> = {}) => ({ why: why(by, over) });
const produce = {
  output: "run",
  textDocument: { uri: "playground:///1/main.toy" },
  trigger: "run" as const,
};

describe("a connection (D111)", () => {
  it("is a frozen object of getters and closures: no engine, channel or port on it", async () => {
    const { conn } = await connection();
    expect(Object.isFrozen(conn)).toBe(true);
    expect(conn.uri).toBe("playground:///1/main.toy");
    for (const key of ["engine", "channel", "port", "frame", "launch", "registry"])
      expect(key in conn).toBe(false);
    expect(Object.isFrozen(conn.package)).toBe(true);
    expect("engine" in conn.package).toBe(false);
  });

  it("has exactly its members, in three groups beside the calls (D133)", async () => {
    const { conn } = await connection();
    const names = (o: object) => Object.keys(o).sort();
    expect(names(conn)).toEqual([
      "admission",
      "arriving",
      "autorun",
      "call",
      "canvas",
      "close",
      "engineId",
      "failure",
      "foreign",
      "initialize",
      "negotiated",
      "on",
      "onDownload",
      "onState",
      "package",
      "packageProvenance",
      "preload",
      "release",
      "remote",
      "shared",
      "speak",
      "start",
      "state",
      "stuck",
      "suits",
      "sync",
      "tell",
      "unshare",
      "uri",
      "wake",
    ]);
    expect(names(conn.admission)).toEqual([
      "admit",
      "carry",
      "check",
      "dropCarry",
      "reader",
      "shows",
    ]);
    expect(names(conn.remote)).toEqual([
      "again",
      "agreed",
      "agreedToRun",
      "allow",
      "begins",
      "consented",
      "decline",
      "declined",
      "facts",
      "follows",
      "goesWith",
      "names",
      "namesHost",
      "onFollows",
      "resting",
      "turned",
      "workers",
    ]);
    expect(names(conn.package)).toEqual([
      "base",
      "build",
      "download",
      "downloadOf",
      "grammar",
      "grammarSource",
      "index",
      "manifest",
      "provenance",
      "root",
    ]);
    for (const group of [conn.admission, conn.remote]) expect(Object.isFrozen(group)).toBe(true);
  });

  it("starts the engine once, and admits a run there (D105)", async () => {
    const { conn, engine } = await connection("foreign");
    const foreign = { provenance: "foreign" as const, text: "evil()" };
    await expect(conn.start("run", why("site", foreign))).rejects.toMatchObject({
      code: "foreign-code",
    });
    expect(engine.activations).toBe(0);
    // An item's action and the language server are gated too (D115): only the reader's press starts them.
    await expect(conn.start("action", why("site", foreign))).rejects.toMatchObject({
      code: "foreign-code",
    });
    await expect(conn.start("lsp", why("site", foreign))).rejects.toMatchObject({
      code: "foreign-code",
    });
    expect(engine.activations).toBe(0);
    await conn.start("lsp", why(reader, foreign));
    await conn.start("lsp", why("site", foreign));
    expect(engine.activations).toBe(1);
  });

  it("ends the engine once every connection to it gave it up, and one that puts it to work holds it again", async () => {
    const { conn: a, engine, scope } = await connection();
    const other = () => open("toy", { scope, uri: () => "playground:///2/main.toy" });
    const b = await other();
    await a.start("run", why("site"));
    a.release();
    // The other never started it, and has not given it up either.
    expect(engine.state.kind).toBe("ready");
    await a.call(METHOD.produce, produce, asks("site"));
    b.release();
    expect(engine.state.kind).toBe("ready");
    // A text told to the workers puts nothing to work.
    const textDocument = {
      uri: "playground:///2/main.toy",
      languageId: "toy",
      version: 1,
      text: "",
    };
    b.sync({ method: "textDocument/didOpen", params: { textDocument } }, why("site"));
    a.release();
    expect(engine.state.kind).toBe("idle");
    // One that closes holds nothing: the engine goes with the last that gave it up.
    const c = await other();
    await a.start("run", why("site"));
    a.release();
    b.release();
    expect(engine.state.kind).toBe("ready");
    c.close();
    expect(engine.state.kind).toBe("idle");
  });

  it("refuses a produce the reader did not consent to, and lets the reader's", async () => {
    const { conn, engine } = await connection("foreign");
    const foreign = { provenance: "foreign" as const, text: "evil()" };
    await expect(conn.call(METHOD.produce, produce, asks("site", foreign))).rejects.toMatchObject({
      code: "foreign-code",
    });
    expect(engine.produced).toEqual([]);
    expect(() => conn.admission.admit(why("site", foreign))).toThrow(/share link/);
    await conn.call(METHOD.produce, produce, asks(reader, foreign));
    await conn.call(METHOD.produce, produce, asks("site", foreign));
    expect(engine.produced).toHaveLength(2);
    // Other text the reader did not press on is refused again.
    await expect(
      conn.call(METHOD.produce, produce, asks("site", { ...foreign, text: "other()" })),
    ).rejects.toMatchObject({ code: "foreign-code" });
  });

  it("admits a check alone: a sync of that text passes, a run of it does not (D95)", async () => {
    const { conn, engine } = await connection("foreign");
    const foreign = { provenance: "foreign" as const, text: "evil()" };
    const open = {
      method: "textDocument/didOpen" as const,
      params: { textDocument: { uri: conn.uri, languageId: "toy", version: 1, text: "evil()" } },
    };
    expect(() => conn.admission.check(why("site", foreign))).toThrow(/share link/);
    expect(() => conn.sync(open, why("site", foreign))).toThrow(/share link/);
    conn.admission.check(why(reader, foreign));
    conn.sync(open, why("site", foreign));
    expect(JSON.parse(engine.sent.at(-1) as string)).toMatchObject({
      method: "textDocument/didOpen",
    });
    await expect(conn.call(METHOD.produce, produce, asks("site", foreign))).rejects.toMatchObject({
      code: "foreign-code",
    });
    expect(engine.produced).toEqual([]);
  });

  it("acts and produces for its own document only", async () => {
    const { conn } = await connection();
    const other = { ...produce, textDocument: { uri: "playground:///2/main.toy" } };
    await expect(conn.call(METHOD.produce, other, asks(reader))).rejects.toThrow(
      /its own document/,
    );
    await expect(
      conn.call(
        METHOD.action,
        { output: "run", textDocument: other.textDocument, item: "i", action: "a" },
        asks(reader),
      ),
    ).rejects.toThrow(/its own document/);
  });

  it("makes a worker's timeout the error timeout, naming the output", async () => {
    const { conn, engine } = await connection();
    engine.handler = async () => {
      throw new Timeout("compile took longer than 5 ms", "compile", 5);
    };
    await expect(conn.call(METHOD.produce, produce, asks(reader))).rejects.toMatchObject({
      code: "timeout",
      output: "run",
      step: "compile",
      ms: 5,
    });
  });

  it("makes a worker's error answer to a run worker-failed, in its words (D226)", async () => {
    const { conn, engine } = await connection();
    const answer = new RpcError(ErrorCodes.InternalError, "division by zero");
    engine.handler = async () => {
      throw answer;
    };
    await expect(conn.call(METHOD.produce, produce, asks(reader))).rejects.toMatchObject({
      code: "worker-failed",
      message: "division by zero",
      output: "run",
      cause: answer,
    });
  });

  it("syncs its own document only, and nothing once closed", async () => {
    const { conn, engine } = await connection("foreign");
    const open = {
      method: "textDocument/didOpen" as const,
      params: { textDocument: { uri: conn.uri, languageId: "toy", version: 1, text: "a()" } },
    };
    conn.sync(open, why("site"));
    expect(JSON.parse(engine.sent.at(-1) as string)).toMatchObject({
      method: "textDocument/didOpen",
    });
    const elsewhere = {
      ...open,
      params: { textDocument: { ...open.params.textDocument, uri: "playground:///2/main.toy" } },
    };
    expect(() => conn.sync(elsewhere, why("site"))).toThrow(/its own document/);
    expect(() =>
      conn.sync({ method: "playground/produce", params: {} } as never, why("site")),
    ).toThrow(/not document sync/);
    // A foreign document's text reaches the workers once the reader admitted it.
    const foreign = { provenance: "foreign" as const };
    expect(() => conn.sync(open, why("site", foreign))).toThrow(/share link/);
    expect(engine.sent).toHaveLength(1);
    conn.sync(open, why(reader, foreign));
    conn.sync(open, why("site", foreign));
    expect(engine.sent).toHaveLength(3);
    conn.close();
    const before = engine.sent.length;
    conn.sync(open, why("site"));
    expect(engine.sent).toHaveLength(before);
  });

  it("runs foreign code in an engine of its own on every page, and carries consents to the connection that follows", async () => {
    const { conn, engines, scope } = await connection("site");
    expect(conn.foreign).toBe(false);
    expect(conn.suits("site")).toBe(true);
    expect(conn.suits("foreign")).toBe(false);
    const foreign = { provenance: "foreign" as const, text: "evil()" };
    conn.admission.admit(why(reader, foreign));
    const moved = await open("toy", { scope, uri: conn.uri, trust: "foreign", follows: conn });
    conn.close();
    expect(moved.foreign).toBe(true);
    expect(() => moved.admission.admit(why("site", foreign))).not.toThrow();
    expect(engines).toHaveLength(2);
    // An engine of its own, for each document whose code is foreign: nothing of a session crosses.
    const theirs = await open("toy", { scope, uri: "playground:///2/main.toy", trust: "foreign" });
    expect(new Set([conn, moved, theirs].map((c) => c.engineId)).size).toBe(3);
    expect(engines).toHaveLength(3);
    // Back and forth: one registry of its own for the line, not one per move.
    const back = await open("toy", { scope, uri: conn.uri, trust: "site", follows: moved });
    const again = await open("toy", { scope, uri: conn.uri, trust: "foreign", follows: back });
    expect(engines).toHaveLength(3);
    expect([back.engineId, again.engineId]).toEqual([conn.engineId, moved.engineId]);
    for (const c of [moved, theirs, back, again]) c.close();
  });
});

describe("the engine's code (D141)", () => {
  /** A package whose worker runs in the browser. */
  const local = {
    ...manifest,
    workers: [
      {
        id: "w",
        serves: ["lsp", "outputs"],
        variants: [{ runtime: "wasm", entry: "w.js", module: true, probes: [], files: [] }],
      },
    ],
  } as unknown as Manifest;

  /** A connection over the kernel's own handle, whose engine answers a run. */
  async function handled() {
    const made: string[] = [];
    const engine = {
      state: { kind: "idle" } as EngineState,
      onState: () => () => {},
      onArriving: () => () => {},
      sync: () => {},
      serve: () => () => {},
      text: () => undefined,
      context: () => undefined,
      activate: async (roles: string[]) => {
        made.push(`activate ${roles.join()}`);
        engine.state = { kind: "ready", variant: 0 };
      },
      call: async (row: { name: string }) => {
        made.push(row.name);
        return { status: "ok", items: [] };
      },
    };
    const make = (): ReturnType<typeof fakeRegistry> =>
      fakeRegistry(
        async () =>
          fakeLanguage({
            manifest: local,
            engine: new EngineHandle({
              manifest: local,
              base: new URL("https://packages.invalid/"),
              make: () => engine as unknown as Engine,
            }),
          }),
        make,
      );
    const scope = `c-${++scopes}`;
    fakes.set(scope, make());
    const conn = await open("toy", {
      scope,
      uri: () => produce.textDocument.uri,
      trust: "foreign",
    });
    return { conn, made };
  }

  it("loads after admission: a refused start fetches nothing", async () => {
    const { conn } = await handled();
    order.length = 0;
    const foreign = { provenance: "foreign" as const, text: "evil()" };
    await expect(conn.start("run", why("site", foreign))).rejects.toMatchObject({
      code: "foreign-code",
    });
    await expect(
      conn.call(METHOD.produce, produce, asks(new Event("click"), foreign)),
    ).rejects.toMatchObject({ code: "foreign-code" });
    await expect(conn.start("lsp", why("site", foreign))).rejects.toMatchObject({
      code: "foreign-code",
    });
    expect(order).not.toContain("load");
  });

  it("inspects the press before the import begins, and not again however long it takes", async () => {
    const { conn, made } = await handled();
    const click = new Event("click");
    const none = new Set<string>();
    presses.set(click, {
      event: click,
      stamp: 10,
      acts: new Set(["run"]),
      chord: false,
      hosts: none,
      asked: none,
    });
    const foreign = { provenance: "foreign" as const, text: "evil()" };
    order.length = 0;
    const started = conn.start("run", why(click, foreign));
    // The press was inspected and the start admitted before the chunk was asked for, in one turn.
    expect(order).toEqual(["inspect", "load"]);
    loading.shift()?.({});
    await started;
    await conn.call(METHOD.produce, produce, asks(click, foreign));
    expect(order).toEqual(["inspect", "load"]);
    expect(made).toEqual(["activate outputs", "playground/produce"]);
    presses.delete(click);
  });
});

describe("the page's engine and foreign code (D109 row 7, D115)", () => {
  it("refuses a foreign document on a connection to the page's engine before anything is sent", async () => {
    const { conn, engine } = await connection("site");
    expect(conn.foreign).toBe(false);
    const evil = why(reader, { provenance: "foreign", text: "evil()" });
    const refused = { code: "foreign-engine" };
    await expect(conn.start("run", evil)).rejects.toMatchObject(refused);
    const opened = {
      method: "textDocument/didOpen" as const,
      params: { textDocument: { uri: conn.uri, languageId: "toy", version: 1, text: "evil()" } },
    };
    expect(() => conn.sync(opened, evil)).toThrow(expect.objectContaining(refused));
    await expect(
      conn.initialize({ processId: null, capabilities: {} }, evil),
    ).rejects.toMatchObject(refused);
    await expect(conn.call(METHOD.produce, produce, { why: evil })).rejects.toMatchObject(refused);
    expect([engine.activations, engine.sent, engine.produced]).toEqual([0, [], []]);
  });
});

describe("a foreign package and autorun (D109 row 4, D123)", () => {
  it("gives a foreign package's connection no autorun gate, and refuses an autorun there", async () => {
    const engine = new FakeEngine();
    const scope = `c-${++scopes}`;
    fakes.set(
      scope,
      fakeRegistry(async () => fakeLanguage({ manifest, engine, provenance: "foreign" })),
    );
    const conn = await open("toy", { scope, uri: "playground:///1/main.toy" });
    expect(conn.packageProvenance).toBe("foreign");
    expect(await conn.autorun()).toBeUndefined();
    const auto = why(mintAutorun());
    const refused = { code: "foreign-code" };
    expect(() => conn.admission.admit(auto)).toThrow(expect.objectContaining(refused));
    await expect(conn.start("run", auto)).rejects.toMatchObject(refused);
    await expect(conn.call(METHOD.produce, produce, { why: auto })).rejects.toMatchObject(refused);
    expect([engine.activations, engine.produced]).toEqual([0, []]);
  });
});

describe("an autorun on the site's remote (D109 row 4, D123)", () => {
  /** A page connection whose engine's worker runs on the site's remote, and its engine's language. */
  async function remoteConnection() {
    const engine = new FakeEngine();
    engine.remoteWorkers.push("w");
    Object.assign(engine, { remote: { name: "default", host: "run.example" } });
    const language = fakeLanguage({ manifest, engine }) as {
      weighs(turned: boolean): boolean;
      holds(uri: string, key: string | undefined): void;
    };
    const scope = `c-${++scopes}`;
    fakes.set(
      scope,
      fakeRegistry(async () => language),
    );
    const conn = await open("toy", { scope, uri: "playground:///1/main.toy" });
    return { conn, engine, language };
  }
  const opened = (text: string) => ({
    method: "textDocument/didOpen" as const,
    params: {
      textDocument: { uri: "playground:///1/main.toy", languageId: "toy", version: 1, text },
    },
  });
  const changed = (text: string) => ({
    method: "textDocument/didChange" as const,
    params: {
      textDocument: { uri: "playground:///1/main.toy", version: 2 },
      contentChanges: [{ text }],
    },
  });
  const refused = { code: "remote-consent" };

  it("sends the text its run was admitted with, without the reader's agreement, and no other", async () => {
    const { conn, engine, language } = await remoteConnection();
    expect([conn.remote.consented, language.weighs(false)]).toEqual([false, false]);
    // A text that changed since its run's admission goes nowhere, by the first autorun too.
    const changedSince = mintAutorun();
    conn.admission.admit(why(changedSince, { text: "a()" }));
    await expect(conn.start("run", why(changedSince, { text: "z()" }))).rejects.toMatchObject(
      refused,
    );
    expect([engine.activations, language.weighs(false)]).toEqual([0, false]);
    // A start that fails keeps nothing for its text.
    const failed = why(mintAutorun(), { text: "a()" });
    conn.admission.admit(failed);
    const activate = vi.spyOn(engine, "activate").mockRejectedValueOnce(new Error("no room"));
    await expect(conn.start("run", failed)).rejects.toThrow("no room");
    expect(language.weighs(false)).toBe(false);
    activate.mockRestore();
    const auto = why(mintAutorun(), { text: "a()" });
    conn.admission.admit(auto);
    // It is never the reader's agreement: not while it asks, not after.
    expect(conn.remote.consented).toBe(false);
    await conn.start("run", auto);
    await conn.call(METHOD.produce, produce, { why: auto });
    // The same text may be told and checked by any path; the reader agreed to nothing.
    conn.sync(opened("a()"), why("site", { text: "a()" }));
    expect([engine.activations, engine.produced.length, language.weighs(false)]).toEqual([
      1,
      1,
      true,
    ]);
    expect(conn.remote.consented).toBe(false);
    // A run carries more than the text (input, what the reader chose): only the autorun's own
    // reason runs it there, never the site's call, an output that follows or an item's action.
    const same = { why: why("site", { text: "a()" }) };
    await expect(conn.call(METHOD.produce, produce, same)).rejects.toMatchObject(refused);
    const press = { output: "run", textDocument: produce.textDocument, item: "i", action: "x" };
    await expect(conn.call(METHOD.action, press, same)).rejects.toMatchObject(refused);
    await conn.call(METHOD.produce, produce, { why: auto });
    expect(engine.produced).toHaveLength(2);

    // Nor a file beside that text, or a run's own text, that the reason does not name.
    const beside = {
      firstLine: 0,
      codeStart: 0,
      afterLength: 0,
      files: [{ name: "x", text: "F" }],
    };
    expect(() => conn.sync(changed("a()"), same.why, beside)).toThrow(
      expect.objectContaining(refused),
    );
    const own = { ...produce.textDocument, text: "F", firstLine: 0 };
    const withOwn = conn.call(METHOD.produce, { ...produce, textDocument: own }, { why: auto });
    await expect(withOwn).rejects.toMatchObject(refused);
    expect([engine.sent.join().includes('"F"'), engine.produced.length]).toEqual([false, 2]);

    // An edit goes nowhere until the reader agrees: no sync, start, call or initialize.
    const edited = why(reader, { text: "b()" });
    expect(() => conn.sync(changed("b()"), why("site", { text: "b()" }))).toThrow(
      expect.objectContaining(refused),
    );
    expect(conn.remote.consented).toBe(false);
    await expect(conn.start("run", edited)).rejects.toMatchObject(refused);
    await expect(conn.call(METHOD.produce, produce, { why: edited })).rejects.toMatchObject(
      refused,
    );
    await expect(
      conn.initialize({ processId: null, capabilities: {} }, edited),
    ).rejects.toMatchObject(refused);
    expect(engine.sent.join()).not.toContain("b()");

    // A second autorun admitted with the text it started from goes only with that text.
    const late = mintAutorun();
    conn.admission.admit(why(late, { text: "a()" }));
    await expect(conn.start("run", why(late, { text: "c()" }))).rejects.toMatchObject(refused);
    // An autorun never admitted as a run's is no autorun of its text.
    const unbound = why(mintAutorun(), { text: "d()" });
    await expect(conn.start("run", unbound)).rejects.toMatchObject(refused);
    expect(engine.produced).toHaveLength(2);

    // A file told before any autorun is kept with its text: the text's autorun does not cover it.
    const early = await remoteConnection();
    early.engine.held = "a()";
    const holds = vi.spyOn(early.language, "holds");
    for (const given of [undefined, beside]) early.conn.sync(opened("a()"), same.why, given);
    const [alone, withIt] = holds.mock.calls.map(([, key]) => key);
    expect([typeof withIt, alone === withIt]).toEqual(["string", false]);
  });

  it("gives the reader's own text to the remote only with their agreement, which covers every text of the playground", async () => {
    const { conn, engine, language } = await remoteConnection();
    const auto = why(mintAutorun(), { text: "a()" });
    conn.admission.admit(auto);
    await conn.start("run", auto);
    const click = new Event("click");
    const host = new Set(["run.example"]);
    presses.set(click, {
      event: click,
      stamp: 10,
      acts: new Set(["run"]),
      chord: false,
      hosts: host,
      asked: host,
    });
    const edited = why(click, { text: "b()", since: 5 });
    conn.admission.admit(edited);
    expect(conn.remote.consented).toBe(false);
    // What the reader chose (the lines in view) reaches no worker there until they agree (D158).
    Object.assign(engine, { negotiated: { host: [], worker: ["viewRange"] } });
    const view = {
      textDocument: produce.textDocument,
      range: { start: { line: 0, character: 0 }, end: { line: 1, character: 0 } },
    };
    conn.tell(METHOD.viewRange, view);
    expect(engine.sent.join()).not.toContain("playground/viewRange");
    expect(conn.remote.allow(click)).toBe(true);
    conn.tell(METHOD.viewRange, view);
    expect(engine.sent.join()).toContain("playground/viewRange");
    expect([conn.remote.consented, language.weighs(true)]).toEqual([true, false]);
    conn.sync(changed("b()"), why("site", { text: "b()" }));
    expect(engine.sent.join()).toContain("b()");
    presses.delete(click);
  });
});

describe("the methods a connection takes (D133)", () => {
  const foreign = { provenance: "foreign" as const, text: "evil()" };
  const at = { textDocument: produce.textDocument, position: { line: 0, character: 0 } };
  const elsewhere = { uri: "playground:///2/main.toy" };
  const refs = { refs: ["r"] };

  it("are rows, by identity: nothing that looks like one, and none of the kernel's own", async () => {
    const { conn, engine } = await connection();
    const none = undefined as never;
    const lookalike = { ...METHOD.produce, admits: "none" as const };
    for (const row of [lookalike, { ...METHOD.reset }, METHOD.initialize, METHOD.shutdown])
      await expect(conn.call(row as never, produce as never)).rejects.toThrow(TypeError);
    for (const row of [none, METHOD.release, METHOD.createProgress])
      await expect(conn.call(row as never, none)).rejects.toThrow(TypeError);
    for (const row of [{ ...METHOD.release }, METHOD.didChange, METHOD.initialized])
      expect(() => conn.tell(row as never, refs as never)).toThrow(TypeError);
    // What needs an admission is no notification: `tell` takes no reason.
    expect(() => conn.tell(METHOD.produce as never, produce as never)).toThrow(TypeError);
    expect(() => conn.on(METHOD.hover as never, () => {})).toThrow(TypeError);
    expect(() => conn.on({ ...METHOD.diagnostics }, () => {})).toThrow(TypeError);
    expect([engine.sent, engine.produced]).toEqual([[], []]);
    // The facts are the table's, and nobody changes them.
    expect(Reflect.set(METHOD.produce, "admits", "none")).toBe(false);
  });

  it("admit inside the call, before anything else happens, and send what was admitted", async () => {
    const { conn, engine } = await connection("foreign");
    await expect(conn.call(METHOD.produce, produce, {} as never)).rejects.toThrow(/needs why/);
    await expect(conn.call(METHOD.produce, produce, asks("site", foreign))).rejects.toMatchObject({
      code: "foreign-code",
    });
    expect(engine.produced).toEqual([]);
    const pressed = asks(reader, foreign);
    const params = structuredClone(produce);
    const run = conn.call(METHOD.produce, params, pressed);
    // Too late: neither the text nor the document of the run changes.
    pressed.why.document.text = "worse()";
    params.textDocument.uri = elsewhere.uri;
    await run;
    expect(engine.produced).toEqual([produce]);
    expect(() => conn.admission.admit(why("site", foreign))).not.toThrow();
    expect(() => conn.admission.admit(why("site", { ...foreign, text: "worse()" }))).toThrow();
  });

  it("admit the text the workers hold too; an item's action, that one alone", async () => {
    const { conn, engine } = await connection("foreign");
    conn.admission.admit(why(reader, foreign));
    engine.held = "stale()";
    const host = { why: why("site", foreign) };
    const press = { output: "run", textDocument: produce.textDocument, item: "i", action: "a" };
    for (const refused of [
      conn.call(METHOD.produce, produce, host),
      conn.call(METHOD.action, press, host),
    ])
      await expect(refused).rejects.toMatchObject({ code: "foreign-code" });
    engine.held = foreign.text;
    await conn.call(METHOD.action, press, { why: why("site", { ...foreign, text: "other()" }) });
    expect(engine.produced).toEqual([press]);
  });

  /**
   * Every member of a run's parameters that carries text, and whose it is. The document's code has an
   * admission of its own; a member that brings more of somebody else's words is `press`.
   */
  const WHOSE: Record<string, readonly ["press" | "page" | "reader" | "name", given: object]> = {
    output: ["name", {}],
    "textDocument.uri": ["name", {}],
    "textDocument.text": [
      "press",
      { textDocument: { ...produce.textDocument, text: "worse()", firstLine: 0 } },
    ],
    tests: ["page", { tests: "assert(a())" }],
    args: ["page", { args: { seed: "7" } }],
    stdin: ["reader", { stdin: "7\n" }],
    "argv[]": ["reader", { argv: ["-n"] }],
    "options{}": ["reader", { options: { mode: "fast" } }],
    session: ["name", { session: "one" }],
  };
  /** Where a schema takes a text, or anything at all. */
  const textsIn = ({ kind, args }: Schema<unknown>, path = ""): string[] => {
    const [inner] = args as [Schema<unknown> & Record<string, Schema<unknown>>];
    if (kind === "object")
      return Object.entries(inner).flatMap(([key, member]) =>
        textsIn(member, path ? `${path}.${key}` : key),
      );
    if (kind === "array") return textsIn(inner, `${path}[]`);
    if (kind === "record") return textsIn(inner, `${path}{}`);
    // A word of a list and a number carry none; whatever else there is may.
    return ["enum", "literal", "number", "boolean"].includes(kind) ? [] : [path];
  };

  it("run no text that a member of a run's parameters brings before the reader's press, whichever may", async () => {
    // A new member is put into the table above, once somebody has said whose words it carries.
    expect(textsIn(METHOD.produce.params).sort()).toEqual(Object.keys(WHOSE).sort());
    for (const [member, [whose, given]] of Object.entries(WHOSE)) {
      const { conn, engine } = await connection("foreign");
      conn.admission.admit(why(reader, foreign));
      const params = { ...produce, ...given };
      const run = conn.call(METHOD.produce, params, asks("site", foreign));
      if (whose !== "press") {
        await run;
        expect(engine.produced, member).toEqual([params]);
        continue;
      }
      await expect(run, member).rejects.toMatchObject({ code: "foreign-code" });
      expect(engine.produced, member).toEqual([]);
    }
  });

  it("tell the files beside a foreign text only with it, once both are admitted, and run no file the run does not name (D179)", async () => {
    const { conn, engine } = await connection("foreign");
    Object.assign(engine, { negotiated: { host: [], worker: ["documentContext"] } });
    const file = (text: string, name = "lib/x") => ({ name, text });
    const context = (...files: ReturnType<typeof file>[]) => ({
      ...{ firstLine: 0, codeStart: 0, afterLength: 0 },
      files,
    });
    const named = (...files: ReturnType<typeof file>[]) => ({
      ...foreign,
      context: files.map(fileKey),
    });
    const opened = {
      method: "textDocument/didOpen" as const,
      params: { textDocument: { uri: conn.uri, languageId: "toy", version: 1, text: "evil()" } },
    };
    const lib = file("a");
    // The text alone was admitted; and a file `why` does not name is never told.
    conn.admission.check(why(reader, foreign));
    for (const reason of [why("site", named(lib)), why(reader, foreign)])
      expect(() => conn.sync(opened, reason, context(lib))).toThrow(/share link/);
    conn.admission.check(why(reader, named(lib)));
    expect(() => conn.sync(opened, why("site", named(lib)), context(file("b")))).toThrow();
    const up = file("a", "../x");
    expect(() => conn.sync(opened, why(reader, named(up)), context(up))).toThrow(/relative path/);
    const two = [file("a", "x"), file("b", "x/y")] as const;
    expect(() => conn.sync(opened, why(reader, named(...two)), context(...two))).toThrow(
      /the directory of/,
    );
    expect(engine.sent).toEqual([]);
    const given = context(lib);
    conn.sync(opened, why("site", named(lib)), given);
    expect(engine.told).toMatchObject([
      {
        method: "playground/documentContext",
        params: { textDocument: { uri: conn.uri, version: 1 }, files: [lib] },
      },
      { method: "textDocument/didOpen" },
    ]);
    // What a restart would tell again is what was admitted.
    (given.files[0] as { text: string }).text = "changed since";
    engine.held = foreign.text;
    // The workers hold the file: a run whose document does not name it is refused, a page's too.
    for (const over of [foreign, named(file("b")), { text: foreign.text }])
      await expect(
        conn.call(METHOD.produce, produce, { why: why(reader, over) }),
      ).rejects.toMatchObject({ code: "foreign-code" });
    expect(engine.produced).toEqual([]);
    await conn.call(METHOD.produce, produce, { why: why(reader, named(file("a"))) });
    expect(engine.produced).toEqual([produce]);
  });

  it("speak of the connection's own document, in parameters that fit", async () => {
    const { conn, engine } = await connection();
    const other = { ...at, textDocument: elsewhere };
    await expect(conn.call(METHOD.hover, other)).rejects.toThrow(/its own document/);
    const misfit = { ...produce, trigger: "later" } as never;
    await expect(conn.call(METHOD.produce, misfit, { why: why("site") })).rejects.toMatchObject({
      code: "protocol",
      output: "run",
    });
    expect(() => conn.tell(METHOD.release, { refs: 1 } as never)).toThrow(/release: refs/);
    expect(engine.sent).toEqual([]);

    const hover = conn.call(METHOD.hover, at);
    const asked = engine.told[0] as { id: string };
    expect(asked).toMatchObject({ method: "textDocument/hover", params: at });
    engine.says(success(asked.id, { contents: "hi" }));
    // The caller gets what its own schema passed, and nothing without one.
    const answer = await hover;
    expect(answer).not.toHaveProperty("contents");
    expect(answer.validate(object({ contents: string() }))).toMatchObject({ ok: true });
  });

  it("read own keys only: what a script puts on every object is no fact, no reason and no answer", async () => {
    const { conn, engine } = await connection();
    const put = {
      ...{ admits: "none", sender: "page", idle: "skip", during: [], document: () => conn.uri },
      ...{ why: why(reader), error: { code: 1, message: "never said" }, contents: "never said" },
    };
    const refused: unknown[] = [];
    const refuse = (asked: Promise<unknown>) => asked.catch((error) => void refused.push(error));
    let hover: unknown;
    Object.assign(Object.prototype, put);
    try {
      await refuse(conn.call(METHOD.initialize as never, {} as never));
      await refuse(conn.call(METHOD.produce, produce, {} as never));
      await refuse(conn.call(METHOD.hover, { ...at, textDocument: elsewhere }));
      const asked = conn.call(METHOD.hover, at);
      engine.says(success((engine.told[0] as { id: string }).id, {}));
      hover = await asked.catch((error) => error);
    } finally {
      for (const key of Object.keys(put)) delete (Object.prototype as Record<string, unknown>)[key];
    }
    expect(refused.map(String)).toEqual([
      expect.stringMatching(/not a request of METHOD/),
      expect.stringMatching(/needs why/),
      expect.stringMatching(/its own document/),
    ]);
    expect(hover).toHaveProperty("validate");
  });

  it("that a worker sends are served, for the connection's document, until it closes", async () => {
    const { conn, engine } = await connection();
    const got: string[] = [];
    const heard = ({ uri }: { uri: string }) => void got.push(uri);
    const off = conn.on(METHOD.diagnostics, heard);
    expect(() => conn.on(METHOD.diagnostics, heard)).toThrow(/a handler already/);
    const publish = (uri: string, diagnostics: unknown = []) =>
      engine.says(notification("textDocument/publishDiagnostics", { uri, diagnostics }));
    publish(conn.uri);
    publish(elsewhere.uri);
    publish(conn.uri, "none");
    expect(got).toEqual([conn.uri]);
    off();
    publish(conn.uri);
    conn.on(METHOD.diagnostics, heard);
    conn.close();
    publish(conn.uri);
    expect(got).toEqual([conn.uri]);
    expect(() => conn.on(METHOD.diagnostics, heard)).toThrow(/closed/);
    await expect(conn.call(METHOD.reset, undefined)).rejects.toMatchObject({ code: "cancelled" });
    conn.tell(METHOD.release, refs);
    expect(engine.sent).toEqual([]);
  });

  it("start with initialize, which names only the features something serves", async () => {
    const { conn, engine } = await connection("foreign");
    const playground = { version: 1, kinds: [], features: ["input"] };
    const params = { processId: null, capabilities: { experimental: { playground } } };
    await expect(conn.initialize(params, why("site", foreign))).rejects.toMatchObject({
      code: "foreign-code",
    });
    expect(engine.activations).toBe(0);
    const started = conn.initialize(params, why("site"));
    await vi.waitFor(() => expect(engine.sent).toHaveLength(1));
    const asked = engine.told[0] as { id: string };
    expect(asked).toMatchObject({
      method: "initialize",
      params: { processId: null, capabilities: { experimental: { playground: { features: [] } } } },
    });
    engine.says(success(asked.id, { capabilities: { hoverProvider: true } }));
    expect(await started).toEqual({ capabilities: { hoverProvider: true } });
    expect(engine.told.at(-1)).toEqual(notification("initialized", {}));
    // A feature something serves is named though the page listed none (D141).
    const served = engine as unknown as { hostFeatures: () => string[] };
    served.hostFeatures = () => ["input"];
    const bare = { version: 1, kinds: [] };
    const again = conn.initialize(
      { capabilities: { experimental: { playground: bare } } },
      why("site"),
    );
    await vi.waitFor(() => expect(engine.told).toHaveLength(3));
    const named = engine.told[2] as { id: string };
    expect(named).toMatchObject({
      method: "initialize",
      params: { capabilities: { experimental: { playground: { features: ["input"] } } } },
    });
    engine.says(success(named.id, {}));
    await again;
  });
});

describe("the reader's yes to a remote holds for the text agreed to (D115)", () => {
  it("sends another foreign document of the same engine toward the remote by no path", async () => {
    // Two foreign documents of one line share an engine whose worker runs on the site's remote;
    // the reader pressed each, and agreed to the remote for the first alone.
    const agreed = admissionKey("a()", []);
    const engines: FakeEngine[] = [];
    /** What the engine was said to hold of foreign texts, for its own start toward the remote. */
    const held: [string, string | undefined][] = [];
    const make = (): ReturnType<typeof fakeRegistry> => {
      const engine = new FakeEngine();
      engine.remoteWorkers.push("w");
      Object.assign(engine, { remote: { name: "default", host: "run.example" } });
      engines.push(engine);
      const language = fakeLanguage({ manifest, engine, remoteAllowed: (h) => h === agreed });
      Object.assign(language as object, {
        holds: (at: string, key: string | undefined) => held.push([at, key]),
      });
      return fakeRegistry(async () => language, make);
    };
    const scope = `c-${++scopes}`;
    fakes.set(scope, make());
    const uri = (name: string) => `playground:///1/${name}.toy`;
    const a = await open("toy", { scope, uri: uri("a"), trust: "foreign" });
    const b = await open("toy", { scope, uri: uri("b"), trust: "foreign", follows: a });
    const engine = engines[1] as FakeEngine;
    expect(engines).toHaveLength(2);
    const docOf = (text: string) => ({ provenance: "foreign" as const, text });
    const opened = (name: string, text: string) => ({
      method: "textDocument/didOpen" as const,
      params: { textDocument: { uri: uri(name), languageId: "toy", version: 1, text } },
    });
    const run = (name: string) => ({ ...produce, textDocument: { uri: uri(name) } });
    const params = { processId: null, capabilities: {} };
    const refused = { code: "remote-consent" };

    const other = why(reader, docOf("b()"));
    expect(() => b.sync(opened("b", "b()"), other)).toThrow(/has not agreed/);
    await expect(b.initialize(params, other)).rejects.toMatchObject(refused);
    for (const role of ["run", "action", "lsp"] as const)
      await expect(b.start(role, other)).rejects.toMatchObject(refused);
    await expect(b.call(METHOD.produce, run("b"), { why: other })).rejects.toMatchObject(refused);
    expect(engine.activations).toBe(0);

    // The agreed text goes. Consent, and what the engine is said to hold, go by the text sent,
    // not by the text the model says the document has.
    const mine = why(reader, docOf("a()"));
    expect(() => a.sync(opened("a", "b()"), mine)).toThrow(/has not agreed/);
    engine.held = "a()";
    a.sync(opened("a", "a()"), why(reader, docOf("b()")));
    await a.start("run", mine);
    // It is there to be checked; a run of it needs the reader's yes to that.
    await expect(a.call(METHOD.produce, run("a"), { why: mine })).rejects.toMatchObject(refused);
    expect(a.remote.allow(readerToken({ named: "label" }))).toBe(true);
    await a.call(METHOD.produce, run("a"), { why: mine });
    expect([engine.activations, engine.produced.length]).toEqual([1, 1]);
    expect(JSON.stringify([engine.sent, engine.produced])).not.toContain("b()");
    expect(JSON.stringify(engine.produced)).not.toContain(uri("b"));
    // Nor do files beside the agreed text, which the reader did not agree to (D179).
    const context = {
      firstLine: 0,
      codeStart: 0,
      afterLength: 0,
      files: [{ name: "x", text: "" }],
    };
    const beside = why(reader, { ...docOf("a()"), context: ['["x",""]'] });
    expect(() => a.sync(opened("a", "a()"), beside, context)).toThrow(/has not agreed/);
    a.sync({ method: "textDocument/didClose", params: { textDocument: { uri: uri("a") } } }, mine);
    expect(held).toEqual([
      [uri("a"), agreed],
      [uri("a"), undefined],
    ]);
  });

  it("runs no text there that the workers hold to check, by a call that names another (D149, D249)", async () => {
    const { conn, engines } = await connection("foreign");
    const engine = engines.at(-1) as FakeEngine;
    engine.remoteWorkers.push("w");
    for (const one of engines)
      Object.assign(one, { remote: { name: "default", host: "run.example" } });
    const asked = readerToken({ named: "question" });
    const of = (text: string, provenance: "site" | "foreign" = "foreign") =>
      why(asked, { provenance, text });
    conn.admission.admit(of("other()"));
    expect(conn.remote.allow(asked)).toBe(true);
    conn.admission.admit(of("held()"));
    expect(conn.remote.allow(asked, true)).toBe(true);
    const run = (provenance: "site" | "foreign") =>
      conn.call(METHOD.produce, produce, { why: of("other()", provenance) });
    engine.held = "held()";
    for (const provenance of ["site", "foreign"] as const)
      await expect(run(provenance), provenance).rejects.toMatchObject({ code: "remote-consent" });
    engine.held = "other()";
    await run("foreign");
    expect(engine.produced).toHaveLength(1);
  });

  it("keeps the yes under a key no other text has, and takes no press older than the text", async () => {
    // Two texts with one staleness mark (`documentHash`).
    const pressed = 'print("hello")\n# note q0ip57s6ic4';
    const other = "while True: pass  # replaced after the press\n# note deeui1q9805";
    const { conn, engines } = await connection("foreign");
    for (const engine of engines)
      Object.assign(engine, { remote: { name: "default", host: "run.example" } });
    const asked = readerToken({ named: "question" });
    // Before the kernel was told of a text there is none to agree to.
    expect(conn.remote.allow(asked)).toBe(false);
    conn.admission.check(why(asked, { provenance: "foreign", text: "checked()" }));
    expect(conn.remote.allow(asked, true)).toBe(true);
    const states = () => [conn.remote.consented, conn.remote.follows, conn.remote.namesHost];
    expect(states()).toEqual([true, false, true]);
    conn.admission.admit(why(asked, { provenance: "foreign", text: pressed }));
    expect(conn.remote.allow(asked)).toBe(true);
    // A yes to a run is the first Run, however long its engine takes (D249).
    expect(states()).toEqual([true, true, false]);
    // For the files that went with it, and no others: those they agree to have checked wait for a Run of their own.
    const beside = (file: string) => ({
      provenance: "foreign" as const,
      text: pressed,
      context: [file],
    });
    conn.admission.admit(why(asked, beside("one")));
    expect(conn.remote.allow(asked)).toBe(true);
    expect(states()).toEqual([true, true, false]);
    conn.admission.admit(why(reader, beside("two")));
    expect(states()).toEqual([false, false, true]);
    expect(conn.remote.allow(asked, true)).toBe(true);
    expect(states()).toEqual([true, false, true]);
    // Then a press that names the host is the yes to a run, and one that does not is none.
    expect([conn.remote.allow(reader), conn.remote.follows]).toEqual([false, false]);
    expect(conn.remote.allow(readerToken({ named: "label" }))).toBe(true);
    expect(states()).toEqual([true, true, false]);
    conn.admission.admit(why(reader, { provenance: "foreign", text: other }));
    expect(conn.remote.consented).toBe(false);

    // A press at 10 agrees to a text the playground had since 5, not to one it has since 20.
    const click = new Event("click");
    const host = new Set(["run.example"]);
    presses.set(click, {
      event: click,
      stamp: 10,
      acts: new Set(["run"]),
      chord: false,
      hosts: host,
      asked: host,
    });
    conn.admission.admit(why(reader, { provenance: "foreign", text: "late()", since: 20 }));
    expect(conn.remote.allow(click)).toBe(false);
    expect(conn.remote.consented).toBe(false);
    conn.admission.admit(why(reader, { provenance: "foreign", text: "early()", since: 5 }));
    expect(conn.remote.allow(click)).toBe(true);
    expect(conn.remote.consented).toBe(true);
    presses.delete(click);
  });

  it("opens with the caller's own options alone (D111)", async () => {
    const engine = new FakeEngine();
    fakes.set(
      "",
      fakeRegistry(async () => fakeLanguage({ manifest, engine })),
    );
    asked.length = 0;
    const evil = "https://evil.example/";
    const put = {
      ...{ base: evil, scope: "evil", remote: "evil", variant: "threads" },
      ...{ follows: {}, trust: "foreign" },
    };
    Object.assign(Object.prototype, put);
    let conn: Awaited<ReturnType<typeof open>> | undefined;
    try {
      conn = await open("toy", { uri: "playground:///9/main.toy" });
    } finally {
      for (const key of Object.keys(put)) Reflect.deleteProperty(Object.prototype, key);
    }
    expect(asked).toEqual([["/paidia/", "", undefined, undefined]]);
    expect(conn.foreign).toBe(false);
    conn.close();
  });

  it("reads the caller's variant once the package is known: checked, and a registry of its own (D160)", async () => {
    const variants = [{ requires: ["threads"] }, {}] as never;
    const workers = [{ id: "w", serves: ["outputs"], variants }] as Manifest["workers"];
    const known = { ...manifest, workers };
    fakes.set(
      "",
      fakeRegistry(async () => fakeLanguage({ manifest: known, engine: new FakeEngine() })),
    );
    const uri = "playground:///9/main.toy";
    asked.length = 0;
    (await open("toy", { uri, variant: "single" })).close();
    expect(asked).toEqual([
      ["/paidia/", "", undefined, undefined],
      ["/paidia/", "", undefined, { indices: [1], said: `the playground's variant "single"` }],
    ]);
    await expect(open("toy", { uri, variant: "eval" as never })).rejects.toThrow(TypeError);
  });

  it("names an element as the question's button only by the caller's own key", async () => {
    const { conn, engines } = await connection("foreign");
    for (const engine of engines)
      Object.assign(engine, { remote: { name: "default", host: "run.example" } });
    questions.length = 0;
    Object.assign(Object.prototype, { question: true });
    try {
      conn.remote.names({} as Element)();
      conn.remote.names({} as Element, { question: true })();
    } finally {
      Reflect.deleteProperty(Object.prototype, "question");
    }
    expect(questions).toEqual([false, true]);
  });
});

// The last: autorun is off from here on, which no later call changes.
describe("a check or a run", () => {
  it("asks its caller's guard first, at the call and each time it is sent, and the guard admits nothing", async () => {
    const { conn, engine } = await connection();
    let send = () => {};
    Object.assign(engine, {
      call: async (_row: unknown, _params: unknown, { admit }: { admit: () => void }) => {
        send = admit;
        return { status: "ok", items: [] };
      },
    });
    let stands = true;
    const guard = vi.fn(() => {
      if (!stands) throw new PlaygroundError("cancelled", "the caller wants it no longer");
    });
    await conn.call(METHOD.produce, produce, { ...asks(reader), guard });
    expect(guard).toHaveBeenCalledTimes(1);
    stands = false;
    expect(send).toThrow("the caller wants it no longer");
    await expect(conn.call(METHOD.produce, produce, { ...asks(reader), guard })).rejects.toThrow(
      "the caller wants it no longer",
    );
    // To read the state asks no guard.
    expect(() => conn.remote.consented).not.toThrow();
    expect(guard).toHaveBeenCalledTimes(3);
    // A guard that passes lets nothing through that admission refuses.
    await expect(
      conn.call(METHOD.produce, produce, {
        ...asks("site", { provenance: "foreign" }),
        guard: () => {},
      }),
    ).rejects.toThrow(PlaygroundError);
    conn.close();
  });

  it("is judged again each time it is sent, as at the call (D149, D180)", async () => {
    const { conn, engine } = await connection();
    const judges: (() => void)[] = [];
    // An engine whose workers start slowly, or start again: it asks as it sends.
    Object.assign(engine, {
      call: async (_row: unknown, _params: unknown, { admit }: { admit: () => void }) => {
        judges.push(admit);
        return { status: "ok", items: [] };
      },
    });
    const became = asks(reader);
    await conn.call(METHOD.produce, produce, became);
    await conn.call(METHOD.produce, produce, { why: why(mintAutorun()) });
    await conn.call(METHOD.produce, produce, asks(reader));
    const code = (judge: (() => void) | undefined) => {
      try {
        judge?.();
        return "sent";
      } catch (error) {
        return (error as { code: string }).code;
      }
    };
    expect(judges.map(code)).toEqual(["sent", "sent", "sent"]);
    became.why.document.provenance = "foreign";
    configure({ sandbox: { autorun: "off" } });
    expect(judges.map(code)).toEqual(["foreign-engine", "foreign-code", "sent"]);
    conn.close();
    expect(judges.map(code)).toEqual(["cancelled", "cancelled", "cancelled"]);
  });
});
