/**
 * A connection (D111): admission inside its paths, the closed list of queries, a document's
 * own sync, and nothing of the engine on the object itself.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Manifest } from "../protocol/index.ts";
import { fakeLanguage, fakeRegistry } from "../core/kernel-fake.ts";
import type { Why, WhyDocument } from "./admit.ts";
import { configure } from "./config.ts";
import type { EngineState } from "./engine.ts";
import { open } from "./connection.ts";
import { readerToken } from "./node.ts";
import { Timeout } from "./rpc.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("./registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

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
  text(_uri: string): string | undefined {
    return undefined;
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
async function connection(trust?: "page" | "foreign") {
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
  return { conn, engine: engines[0] as FakeEngine, engines, scope };
}

const doc = (over: Partial<WhyDocument> = {}): WhyDocument => ({
  provenance: "page",
  since: 0,
  text: "a()",
  ...over,
});
const reader = readerToken();
const why = (by: Why["by"], over: Partial<WhyDocument> = {}): Why => ({ by, document: doc(over) });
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

  it("starts the engine once, and admits a run there (D105)", async () => {
    const { conn, engine } = await connection();
    const foreign = { provenance: "foreign" as const, text: "evil()" };
    await expect(conn.start("run", why("host", foreign))).rejects.toMatchObject({
      code: "foreign-code",
    });
    expect(engine.activations).toBe(0);
    // An item's action and the language server are gated too (D115): only the reader's press starts them.
    await expect(conn.start("action", why("host", foreign))).rejects.toMatchObject({
      code: "foreign-code",
    });
    await expect(conn.start("lsp", why("host", foreign))).rejects.toMatchObject({
      code: "foreign-code",
    });
    expect(engine.activations).toBe(0);
    await conn.start("lsp", why(reader, foreign));
    await conn.start("lsp", why("host", foreign));
    expect(engine.activations).toBe(1);
  });

  it("refuses a produce the reader did not consent to, and lets the reader's", async () => {
    const { conn, engine } = await connection();
    const foreign = { provenance: "foreign" as const, text: "evil()" };
    await expect(conn.produce(produce, why("host", foreign))).rejects.toMatchObject({
      code: "foreign-code",
    });
    expect(engine.produced).toEqual([]);
    expect(() => conn.admit(why("host", foreign))).toThrow(/share link/);
    await conn.produce(produce, why(reader, foreign));
    await conn.produce(produce, why("host", foreign));
    expect(engine.produced).toHaveLength(2);
    // Other text the reader did not press on is refused again.
    await expect(
      conn.produce(produce, why("host", { ...foreign, text: "other()" })),
    ).rejects.toMatchObject({ code: "foreign-code" });
  });

  it("acts and produces for its own document only", async () => {
    const { conn } = await connection();
    const other = { ...produce, textDocument: { uri: "playground:///2/main.toy" } };
    await expect(conn.produce(other, why(reader))).rejects.toThrow(/its own document/);
    await expect(
      conn.action(
        { output: "run", textDocument: other.textDocument, item: "i", action: "a" },
        why(reader),
      ),
    ).rejects.toThrow(/its own document/);
  });

  it("makes a worker's timeout the error timeout, naming the output", async () => {
    const { conn, engine } = await connection();
    engine.handler = async () => {
      throw new Timeout("compile took longer than 5 ms", "compile", 5);
    };
    await expect(conn.produce(produce, why(reader))).rejects.toMatchObject({
      code: "timeout",
      output: "run",
      step: "compile",
      ms: 5,
    });
  });

  it("syncs its own document only, and nothing once closed", async () => {
    const { conn, engine } = await connection();
    const open = {
      method: "textDocument/didOpen" as const,
      params: { textDocument: { uri: conn.uri, languageId: "toy", version: 1, text: "a()" } },
    };
    conn.sync(open, why("host"));
    expect(JSON.parse(engine.sent.at(-1) as string)).toMatchObject({
      method: "textDocument/didOpen",
    });
    const elsewhere = {
      ...open,
      params: { textDocument: { ...open.params.textDocument, uri: "playground:///2/main.toy" } },
    };
    expect(() => conn.sync(elsewhere, why("host"))).toThrow(/its own document/);
    expect(() =>
      conn.sync({ method: "playground/produce", params: {} } as never, why("host")),
    ).toThrow(/not document sync/);
    conn.close();
    const before = engine.sent.length;
    conn.sync(open, why("host"));
    expect(engine.sent).toHaveLength(before);
  });

  it("sends through request() and notify() only the queries of its closed list", async () => {
    const { conn, engine } = await connection();
    await conn.start("lsp", why("host"));
    expect(() => conn.request("playground/produce" as never)).toThrow(/is not a query/);
    expect(() => conn.request("initialize" as never)).toThrow(/is not a query/);
    expect(() => conn.notify("textDocument/didOpen" as never)).toThrow(/not a query notification/);
    const hover = conn.request("textDocument/hover", { position: { line: 0, character: 0 } });
    hover.result.catch(() => {});
    conn.notify("$/cancelRequest", { id: "q-1" });
    const methods = engine.sent.map((s) => (JSON.parse(s) as { method: string }).method);
    expect(methods).toEqual(["textDocument/hover", "$/cancelRequest"]);
    // The engine's query link goes when it stops: what waits is rejected.
    engine.close();
    await expect(hover.result).rejects.toThrow();
  });

  it("gives the editor library a transport that sends queries, and each document's sync through its own connection", async () => {
    const { conn, engine, scope } = await connection();
    const second = await open("toy", { scope, uri: "playground:///2/main.toy" });
    const transport = conn.transport(why("host"));
    const answers: string[] = [];
    transport.subscribe((m) => answers.push(m));
    transport.send(
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "textDocument/hover", params: {} }),
    );
    transport.send(
      JSON.stringify({ jsonrpc: "2.0", id: 2, method: "playground/produce", params: {} }),
    );
    // The second document's sync goes to the engine only once its connection was given a reason.
    second.admit(why("host"));
    const didOpen = (uri: string) =>
      JSON.stringify({
        jsonrpc: "2.0",
        method: "textDocument/didOpen",
        params: { textDocument: { uri, languageId: "toy", version: 1, text: "x" } },
      });
    transport.send(didOpen("playground:///2/main.toy"));
    transport.send(didOpen("playground:///9/main.toy"));
    await Promise.resolve();
    const sent = engine.sent.map((s) => JSON.parse(s) as { method: string; id?: number });
    expect(sent.map((m) => m.method)).toEqual(["textDocument/hover", "textDocument/didOpen"]);
    expect(JSON.parse(answers[0] as string)).toMatchObject({ id: 2, error: { code: -32601 } });
    second.close();
  });

  it("runs foreign code in an engine of its own on every page, and carries consents to the connection that follows", async () => {
    const { conn, engines, scope } = await connection("page");
    expect(conn.foreign).toBe(false);
    expect(conn.suits("page")).toBe(true);
    expect(conn.suits("foreign")).toBe(false);
    const foreign = { provenance: "foreign" as const, text: "evil()" };
    conn.admit(why(reader, foreign));
    const moved = await open("toy", { scope, uri: conn.uri, trust: "foreign", follows: conn });
    conn.close();
    expect(moved.foreign).toBe(true);
    expect(() => moved.admit(why("host", foreign))).not.toThrow();
    expect(engines).toHaveLength(2);
    // Back and forth: one registry of its own for the line, not one per move.
    const back = await open("toy", { scope, uri: conn.uri, trust: "page", follows: moved });
    const again = await open("toy", { scope, uri: conn.uri, trust: "foreign", follows: back });
    expect(engines).toHaveLength(2);
    for (const c of [moved, back, again]) c.close();
  });
});
