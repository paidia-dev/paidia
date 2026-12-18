import { afterEach, describe, expect, it, vi } from "vitest";
import { serve } from "./frame.ts";

/** A window as `serve` sees it: an origin, a parent, and what it was told. */
function fakeWindow(origin: string, ownParent: boolean, policy = "default-src 'none'") {
  const told: unknown[] = [];
  const listeners: ((event: unknown) => void)[] = [];
  const parent = { postMessage: (m: unknown) => told.push(m) };
  const document = { querySelector: () => ({ getAttribute: () => policy }) };
  const self: Record<string, unknown> = {
    origin,
    addEventListener: (_: string, listener: (event: unknown) => void) => listeners.push(listener),
    document,
  };
  self["parent"] = ownParent ? self : parent;
  return { window: self as unknown as Window, told, listeners, parent };
}

describe("the frame", () => {
  it("listens only when sandboxed (an opaque origin) and inside a page", () => {
    const sandboxed = fakeWindow("null", false);
    serve(sandboxed.window);
    expect(sandboxed.told).toEqual([
      { type: "listening", protocol: 1, policy: "default-src 'none'" },
    ]);

    for (const [origin, ownParent] of [
      ["http://127.0.0.1:4310", false],
      ["null", true],
    ] as const) {
      const w = fakeWindow(origin, ownParent);
      serve(w.window);
      expect(w.told).toEqual([]);
    }
  });
});

/** `answer`, a module that returns `value`; 39 bytes whatever the value. */
const answerWasm = (value: number) =>
  new Uint8Array([
    0,
    97,
    115,
    109,
    1,
    0,
    0,
    0,
    1,
    5,
    1,
    96,
    0,
    1,
    127,
    3,
    2,
    1,
    0,
    7,
    10,
    1,
    6,
    97,
    110,
    115,
    119,
    101,
    114,
    0,
    0,
    10,
    6,
    1,
    4,
    0,
    65,
    value,
    11,
  ]);
const sha256 = async (bytes: Uint8Array<ArrayBuffer>) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
const answerOf = (module: unknown) =>
  (new WebAssembly.Instance(module as WebAssembly.Module).exports["answer"] as () => number)();

const WASM_POLICY = "default-src 'none'; script-src 'sha256-X' blob: 'wasm-unsafe-eval'";
const PLAIN_POLICY = "default-src 'none'; script-src 'sha256-X' blob:";

const ports: MessagePort[] = [];
afterEach(() => {
  for (const port of ports.splice(0)) port.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/**
 * A frame connected to a page, whose workers are the test: `start` gives the control port the
 * frame handed a worker, and `ask` asks there for a Module as a worker's bootstrap does.
 */
function connectedFrame(policy: string) {
  const boots: { compiles: boolean; control: MessagePort }[] = [];
  vi.stubGlobal(
    "Worker",
    class {
      postMessage(boot: { compiles: boolean; control: MessagePort }) {
        boots.push(boot);
        ports.push(boot.control);
      }
      terminate() {}
    },
  );
  const w = fakeWindow("null", false, policy);
  serve(w.window);
  const page = new MessageChannel();
  ports.push(page.port1, page.port2);
  for (const listener of w.listeners)
    listener({
      source: w.parent,
      data: { type: "connect", protocol: 1 },
      ports: [page.port2],
    });
  let asked = 0;
  return {
    async start(worker: string, files: Record<string, Uint8Array<ArrayBuffer>>) {
      const count = boots.length;
      page.port1.postMessage({
        type: "start",
        worker,
        entry: "worker.js",
        module: false,
        files: Object.fromEntries(Object.entries(files).map(([p, b]) => [p, new Blob([b])])),
      });
      await vi.waitFor(() => expect(boots).toHaveLength(count + 1));
      return boots[count] as (typeof boots)[number];
    },
    /** The frame's answer to a request for a file's Module, by path or bytes: it, or `null`. */
    ask(control: MessagePort, of: string | Uint8Array<ArrayBuffer>, extra: object = {}) {
      const id = ++asked;
      const answered = new Promise<unknown>((resolve) => {
        control.addEventListener("message", (event: MessageEvent) => {
          if (event.data.id !== id) return;
          // The bytes come back whatever the answer.
          if (typeof of !== "string")
            expect([...new Uint8Array(event.data.bytes)]).toEqual([...of]);
          resolve(event.data.module);
        });
        control.start();
      });
      if (typeof of === "string") control.postMessage({ type: "module", id, file: of, ...extra });
      else {
        const copy = of.slice().buffer;
        control.postMessage({ type: "module", id, bytes: copy, ...extra }, [copy]);
      }
      return answered;
    },
  };
}

describe("the frame's compiled WebAssembly (D161)", () => {
  it("compiles a file it holds once, under its sha256, for every worker it starts", async () => {
    const compile = vi.spyOn(WebAssembly, "compileStreaming");
    const frame = connectedFrame(WASM_POLICY);
    const first = await frame.start("one", { "answer.wasm": answerWasm(42) });
    expect(first.compiles).toBe(true);
    expect(answerOf(await frame.ask(first.control, answerWasm(42)))).toBe(42);
    expect(compile).toHaveBeenCalledTimes(1);
    // The same worker started again, and another worker of the frame, by path or by bytes:
    // nothing compiles again.
    const again = await frame.start("one", { "answer.wasm": answerWasm(42) });
    expect(answerOf(await frame.ask(again.control, "answer.wasm"))).toBe(42);
    expect(answerOf(await frame.ask(again.control, answerWasm(42)))).toBe(42);
    const other = await frame.start("two", { "lib.wasm": answerWasm(42) });
    expect(answerOf(await frame.ask(other.control, "lib.wasm"))).toBe(42);
    expect(compile).toHaveBeenCalledTimes(1);
    // A path it was not given, and other bytes of the same size, are no file of the worker's.
    expect(await frame.ask(other.control, "answer.wasm")).toBeNull();
    expect(await frame.ask(other.control, answerWasm(7))).toBeNull();
    // Bytes of no file's size are not even hashed.
    const digest = vi.spyOn(crypto.subtle, "digest");
    expect(await frame.ask(other.control, new Uint8Array(5))).toBeNull();
    expect(digest).not.toHaveBeenCalled();

    // A new frame (the engine closed, or another policy) starts with nothing.
    const next = connectedFrame(WASM_POLICY);
    const fresh = await next.start("one", { "answer.wasm": answerWasm(42) });
    expect(answerOf(await next.ask(fresh.control, "answer.wasm"))).toBe(42);
    expect(compile).toHaveBeenCalledTimes(2);
  });

  it("files only what it compiled from its own files: never a Module a worker sends", async () => {
    const frame = connectedFrame(WASM_POLICY);
    const boot = await frame.start("one", { "answer.wasm": answerWasm(42) });
    // A worker that sends a Module of other bytes along with its request is refused, and its
    // claim files nothing: the next request gets the frame's compilation of the file.
    const posted = await WebAssembly.compile(answerWasm(7));
    expect(await frame.ask(boot.control, answerWasm(42), { module: posted })).toBeNull();
    boot.control.postMessage({
      type: "module",
      id: 99,
      sha256: await sha256(answerWasm(42)),
      posted,
    });
    expect(answerOf(await frame.ask(boot.control, answerWasm(42)))).toBe(42);
  });

  it("compiles nothing in a frame whose policy has no WebAssembly", async () => {
    const compile = vi.spyOn(WebAssembly, "compileStreaming");
    const frame = connectedFrame(PLAIN_POLICY);
    const boot = await frame.start("one", { "answer.wasm": answerWasm(42) });
    expect(boot.compiles).toBe(false);
    expect(await frame.ask(boot.control, answerWasm(42))).toBeNull();
    expect(await frame.ask(boot.control, "answer.wasm")).toBeNull();
    expect(compile).not.toHaveBeenCalled();
  });
});
