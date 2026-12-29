import { join } from "node:path";
import { build } from "esbuild";
import { afterEach, describe, expect, it, vi } from "vitest";
import { success } from "../protocol/index.ts";
import { serve } from "./frame.ts";
import { MAX_TEXT } from "./messages.ts";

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

describe("a frame's document", () => {
  /** The one module of the protocol with schemas that each may import: an answer's, and a place's. */
  it.each([
    ["main.ts", "packages/protocol/jsonrpc.ts"],
    ["render-main.ts", "packages/protocol/range.ts"],
  ])("holds no schema of a manifest or an item: %s", async (entry, only) => {
    const entryPoints = [join(import.meta.dirname, entry)];
    const { metafile } = await build({ entryPoints, bundle: true, write: false, metafile: true });
    const inputs = Object.entries(metafile.inputs);
    const schema = "packages/protocol/schema.ts";
    expect(inputs.filter(([path]) => path === schema)).toHaveLength(1);
    const withSchemas = inputs.filter(([, { imports }]) => imports.some((i) => i.path === schema));
    expect(
      withSchemas.map(([path]) => path).filter((path) => path.startsWith("packages/protocol/")),
    ).toEqual([only]);
  });
});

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

/** What the frame told a worker at its start, and the worker: what it `say`s, and whether it was stopped. */
interface Boot {
  compiles: boolean;
  interrupt: boolean;
  control: MessagePort;
  say(message: unknown, ports?: MessagePort[]): void;
  stopped: boolean;
}

/**
 * A frame connected to a page, whose workers are the test: `start` gives the control port the
 * frame handed a worker, and `ask` asks there for a Module as a worker's bootstrap does.
 */
function connectedFrame(policy: string) {
  const boots: Boot[] = [];
  vi.stubGlobal(
    "Worker",
    class {
      onmessage: ((event: { data: unknown; ports: MessagePort[] }) => void) | null = null;
      #boot: Boot | undefined;
      postMessage(message: Omit<Boot, "say" | "stopped"> | string) {
        if (typeof message === "string") return;
        const say = (data: unknown, ports: MessagePort[] = []) => this.onmessage?.({ data, ports });
        this.#boot = { ...message, say, stopped: false };
        boots.push(this.#boot);
        ports.push(message.control);
      }
      terminate() {
        if (this.#boot) this.#boot.stopped = true;
      }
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
  /** What the frame told the page. */
  const heard: {
    type: string;
    worker: string;
    message?: string;
    messages?: string[];
    path?: string;
  }[] = [];
  page.port1.onmessage = (event: MessageEvent) => heard.push(event.data);
  return {
    heard,
    tell: (message: object) => page.port1.postMessage(message),
    async start(worker: string, files: Record<string, Uint8Array<ArrayBuffer>>, extra = {}) {
      const count = boots.length;
      page.port1.postMessage({
        type: "start",
        worker,
        entry: "worker.js",
        module: false,
        files: Object.fromEntries(Object.entries(files).map(([p, b]) => [p, new Blob([b])])),
        ...extra,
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

describe("a worker's lazy files (D189)", () => {
  it("asks the page for one the worker's start named, once until it answers, and for nothing else", async () => {
    const frame = connectedFrame(WASM_POLICY);
    const lazy = ["std.wasm", "late.txt"];
    const { control } = await frame.start("one", { "worker.js": new Uint8Array() }, { lazy });
    await frame.start("two", { "worker.js": new Uint8Array() }, { lazy: ["theirs.txt"] });
    /** The bootstrap's own words, and what it hears. */
    const answers: { type: string; path: string; file?: Blob; message?: string }[] = [];
    control.onmessage = (event: MessageEvent) => {
      if (event.data.type === "file") answers.push(event.data);
    };
    const ask = (...paths: unknown[]) => {
      for (const path of paths) control.postMessage({ type: "file", path });
    };
    const wanted = () => frame.heard.filter((m) => m.type === "wants").map((m) => m.path);
    ask("theirs.txt", "worker.js", "none.txt", "../std.wasm", "https://p.invalid/std.wasm", 7);
    control.postMessage({ type: "file", path: "late.txt", url: "https://p.invalid/" });
    ask("std.wasm", "std.wasm", "late.txt");
    await vi.waitFor(() => expect(wanted()).toEqual(["std.wasm", "late.txt"]));

    // The page's answer goes to the worker that asked; one nobody waits for goes nowhere.
    const file = new Blob([answerWasm(42)]);
    frame.tell({ type: "file", worker: "one", path: "none.txt", file });
    frame.tell({ type: "no-file", worker: "one", path: "late.txt", message: "HTTP 500" });
    frame.tell({ type: "file", worker: "one", path: "std.wasm", file });
    frame.tell({ type: "file", worker: "one", path: "std.wasm", file });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    expect(answers[0]).toEqual({ type: "file", path: "late.txt", message: "HTTP 500" });
    expect(answers[1]).toMatchObject({ path: "std.wasm", file: { size: 39 } });
    // It is a file of the worker's now: the frame compiles it. One that failed may be asked for again.
    expect(answerOf(await frame.ask(control, "std.wasm"))).toBe(42);
    ask("std.wasm", "late.txt");
    await vi.waitFor(() => expect(wanted()).toEqual(["std.wasm", "late.txt", "late.txt"]));
  });
});

describe("the frame's count of a run (D133)", () => {
  const items = (request: number, count: number, item: unknown = 0) =>
    JSON.stringify({
      method: "playground/items",
      params: { request, items: Array(count).fill(item) },
    });

  /** A worker sent the runs 1 and 2, each of at most 3 items, 5 lines and `length` characters. */
  async function running(length = 1000) {
    // The clock stands still, from before the worker starts: only the timer ends the frame's gathering.
    vi.spyOn(performance, "now").mockReturnValue(0);
    const frame = connectedFrame(PLAIN_POLICY);
    const worker = await frame.start("w", {});
    for (const id of [1, 2])
      frame.tell({ type: "run", worker: "w", id, items: 3, lines: 5, length });
    // The port hands messages on in order: what was told before a start that was seen was read.
    await frame.start("after", {});
    /** Every message handed to the page, in order. */
    const handed = () => frame.heard.flatMap((m) => m.messages ?? m.message ?? []);
    /** How many of a run's items' messages came together, each time. */
    const together = () => frame.heard.flatMap((m) => (m.messages ? [m.messages.length] : []));
    return { ...frame, worker, handed, together };
  }

  it("hands on the message that goes past, and stops a worker that sends more", async () => {
    // No answer, so the page's run goes on, and the count with it.
    const malformed = [{ id: 1 }, { ...success(1, null), error: { code: 0, message: "" } }];
    const lines = { kind: "text/plain", data: "\n".repeat(6) };
    for (const past of [items(1, 2), items(1, 1, lines), items(1, 0).padEnd(1001)]) {
      const { worker, heard, handed } = await running();
      const said = [items(1, 1), ...malformed.map((m) => JSON.stringify(m)), items(1, 1), past];
      for (const message of said) worker.say(message);
      // The page tells the worker, which may end the run by itself (D186).
      expect(worker.stopped).toBe(false);
      said.push(items(1, 1));
      worker.say(items(1, 1));
      expect(worker.stopped).toBe(true);
      // What the worker still had on its way goes nowhere.
      worker.say(items(1, 1));
      await vi.waitFor(() => expect(heard.at(-1)?.type).toBe("past"));
      expect(handed().slice(0, -1)).toEqual(said);
    }
  });

  it("counts each run alone, until its answer, and nothing but its items; gathers these, in order", async () => {
    const { worker, handed, together } = await running();
    const step = JSON.stringify({
      method: "playground/progress",
      params: { request: 1, step: "x" },
    });
    const said = [
      ...[items(1, 1), items(1, 1), items(2, 3), items(1, 1), step.padEnd(2000)],
      ...[items(9, 100), "null", "[", "5", JSON.stringify(success(1, { status: "ok" }))],
      ...[items(1, 100), items(2, 0)],
    ];
    for (const message of said) worker.say(message);
    await vi.waitFor(() => expect(handed()).toEqual(said));
    expect(worker.stopped).toBe(false);
    // The first goes at once, the others that came with it together, the last by the timer.
    expect(together()).toEqual([1, 3, 1]);
  });

  it("holds up no first item for the empty list that said that its run begins", async () => {
    for (const [counts, gathered] of [
      [
        [0, 1, 1, 1],
        [1, 1, 2],
      ],
      // Empty lists after the first say nothing: they wait as items do.
      [
        [0, 0, 0, 0],
        [1, 1, 2],
      ],
    ] as const) {
      const { worker, together } = await running();
      for (const count of counts) worker.say(items(1, count));
      // The last ones by the timer: the clock stands still.
      await vi.waitFor(() => expect(together()).toEqual(gathered));
      expect(worker.stopped).toBe(false);
    }
  });

  it("stops a worker that sends too many other messages in a second, on either port (D180)", async () => {
    const step = JSON.stringify({
      method: "playground/progress",
      params: { request: 1, step: "x" },
    });
    for (const [flood, most] of [
      [step, 5000],
      [items(2, 0), 5000],
    ] as const) {
      const { worker, heard, handed } = await running(MAX_TEXT);
      // The empty list that says that a run begins is counted with its run.
      worker.say(items(2, 0));
      let now = 0;
      for (let second = 0; second < 2; second++) {
        now += 1000;
        vi.spyOn(performance, "now").mockReturnValue(now);
        for (let i = 0; i < most; i++) worker.say(flood);
      }
      // A run's items count for their run alone.
      worker.say(items(1, 1));
      worker.say(items(1, 1));
      expect(worker.stopped).toBe(false);
      worker.say(flood);
      expect(worker.stopped).toBe(true);
      worker.say(flood);
      await vi.waitFor(() => expect(heard.at(-1)?.type).toBe("past"));
      // What came before is handed on.
      expect(handed().filter((message) => message === items(1, 1))).toHaveLength(2);
    }
    // What the bootstrap says of refused requests, which a program makes in a loop as easily.
    const { worker, heard } = await running();
    for (let i = 0; i < 5000; i++) worker.control.postMessage({ type: "refused", what: "/x" });
    await vi.waitFor(() => expect(heard.filter((m) => m.type === "refused")).toHaveLength(5000));
    expect(worker.stopped).toBe(false);
    worker.control.postMessage({ type: "refused", what: "/x" });
    await vi.waitFor(() => expect(heard.at(-1)?.type).toBe("past"));
    expect(worker.stopped).toBe(true);
  });

  it("stops a worker that sends more than a few values that are no string, however slowly (D240)", async () => {
    const { worker, heard } = await running();
    let now = 0;
    for (let i = 0; i < 4; i++) {
      expect(worker.stopped).toBe(false);
      now += 60_000;
      vi.spyOn(performance, "now").mockReturnValue(now);
      worker.say([{}]);
    }
    expect(worker.stopped).toBe(true);
    await vi.waitFor(() => expect(heard.at(-1)?.type).toBe("past"));
  });

  it("stops a worker at the first message that hands over a port, on either port (D240)", async () => {
    for (const own of [true, false]) {
      const { worker, heard, handed } = await running();
      const { port1, port2 } = new MessageChannel();
      ports.push(port1);
      if (own) worker.say(items(1, 1), [port2]);
      else worker.control.postMessage({ type: "refused", what: "/x" }, [port2]);
      await vi.waitFor(() => expect(heard.at(-1)?.type).toBe("past"));
      expect(worker.stopped).toBe(true);
      expect([...handed(), ...heard.filter((m) => m.type === "refused")]).toEqual([
        heard.at(-1)?.message,
      ]);
    }
  });

  it("cuts the address of a refused request, and counts what the control port brings by its length (D240)", async () => {
    const { worker, heard } = await running();
    const what = "x".repeat(MAX_TEXT);
    worker.control.postMessage({ type: "refused", what });
    await vi.waitFor(() =>
      expect(heard.at(-1)).toEqual({ type: "refused", worker: "w", what: "x".repeat(500) }),
    );
    expect(worker.stopped).toBe(false);
    // Whatever it is: an option of a compilation, in a list.
    worker.control.postMessage({ type: "module", id: 1, options: { builtins: [what] } });
    await vi.waitFor(() => expect(heard.at(-1)?.type).toBe("past"));
    expect(worker.stopped).toBe(true);
  });

  it("counts each value that the control port brings, an empty text too, and one of no kind that the bootstrap sends as the longest (D240)", async () => {
    for (const builtins of [new Array(MAX_TEXT / 8).fill(""), new Map([[1, 1]]), new Set([1])]) {
      const { worker, heard } = await running();
      const ask = { type: "module", id: 1, options: { builtins } };
      // One is within what a worker may hold at once, as a longest message is.
      for (let i = 0; i < 12 && !worker.stopped; i++) {
        worker.control.postMessage(ask);
        await new Promise((r) => setTimeout(r));
      }
      await vi.waitFor(() => expect(heard.at(-1)?.type).toBe("past"));
      expect(worker.stopped).toBe(true);
    }
  });

  it("forgets a run whose answer was too long, and tells the page whose it was (D240)", async () => {
    const { worker, heard } = await running();
    const parse = vi.spyOn(JSON, "parse");
    for (const id of [1, 2])
      worker.say(`{"jsonrpc":"2.0","id":${id},"result":{`.padEnd(MAX_TEXT + 1));
    worker.say(items(1, 1));
    expect(parse).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(heard.at(-1)?.type).toBe("message"));
    expect(heard.slice(-3, -1)).toEqual(
      [1, 2].map((answers) => ({ type: "too-long", worker: "w", length: MAX_TEXT + 1, answers })),
    );
  });

  it("lets a worker send one longest message that belongs to no run, and no second soon after (D240)", async () => {
    const longest = JSON.stringify({ method: "x/none" }).padEnd(MAX_TEXT);
    const answer = JSON.stringify(success(1, { status: "ok" })).padEnd(MAX_TEXT);
    const { worker, heard, handed } = await running(MAX_TEXT * 2);
    // A run's answer and its items have the run's bound.
    for (const said of [longest, items(2, 1).padEnd(MAX_TEXT), answer]) worker.say(said);
    expect(worker.stopped).toBe(false);
    vi.spyOn(performance, "now").mockReturnValue(1000);
    worker.say(longest);
    expect(worker.stopped).toBe(true);
    await vi.waitFor(() => expect(heard.at(-1)).toMatchObject({ type: "past", worker: "w" }));
    // With the reason, which is the last.
    expect(handed()).toHaveLength(4);
  });

  it("tells the length of a message that is too long, and not its text; one for each run is free (D240)", async () => {
    const { worker, heard } = await running();
    const long = "x".repeat(MAX_TEXT + 1);
    // One each for the runs 1 and 2, and one that is nobody's.
    for (let i = 0; i < 3; i++) worker.say(long);
    expect(worker.stopped).toBe(false);
    worker.say(long);
    expect(worker.stopped).toBe(true);
    await vi.waitFor(() => expect(heard.at(-1)?.type).toBe("past"));
    expect(heard.slice(-4, -1)).toEqual(
      Array(3).fill({ type: "too-long", worker: "w", length: MAX_TEXT + 1 }),
    );
  });

  it("hands on no more together than one message may carry", async () => {
    const { worker, handed, together } = await running(MAX_TEXT * 2);
    const half = items(1, 1).padEnd(MAX_TEXT / 2);
    for (const message of [items(1, 1), half, half, items(1, 0)]) worker.say(message);
    await vi.waitFor(() => expect(handed()).toHaveLength(4));
    expect(together()).toEqual([1, 2, 1]);
  });
});

describe("the interrupt word (D165)", () => {
  /** A word whose worker says that it computes the run 1. */
  const word = (length = 2) => {
    const its = new Int32Array(new SharedArrayBuffer(4 * length));
    if (length > 1) its[1] = 1;
    return its;
  };
  /** Starts a worker and says `words` on its control port, as its bootstrap says one; once the frame read them. */
  async function started(
    frame: ReturnType<typeof connectedFrame>,
    worker: string,
    words: Int32Array[],
    extra: object = { interrupt: true },
  ) {
    const boot = await frame.start(worker, {}, extra);
    for (const word of words) boot.control.postMessage({ type: "interrupt", word });
    boot.control.postMessage({ type: "ready" });
    await vi.waitFor(() => expect(frame.heard).toContainEqual({ type: "started", worker }));
    return boot;
  }

  it("is written for the worker the page names, and for no other", async () => {
    const frame = connectedFrame(PLAIN_POLICY);
    const [one, two, none, long, again] = [word(), word(), word(), word(3), word()];
    // Only a word as the bootstrap makes it, and only the first.
    await started(frame, "one", [new Int32Array(2), word(1), long, one, again]);
    await started(frame, "two", [two]);
    // Started without: what its control port says of a word is not taken.
    expect((await started(frame, "none", [none], {})).interrupt).toBe(false);
    for (const worker of ["one", "two", "none"])
      frame.tell({ type: "run", worker, id: 1, items: 1, lines: 1, length: 1 });
    for (const worker of ["none", "three"]) frame.tell({ type: "interrupt", worker, id: 1 });
    // Nothing beside the two names is taken.
    frame.tell({ type: "interrupt", worker: "two", id: 1, value: 7 });
    frame.tell({ type: "interrupt", worker: "one", id: 1 });
    await vi.waitFor(() => expect(Atomics.load(one, 0)).toBe(2));
    expect([two, none, long, again].map((w) => Atomics.load(w, 0))).toEqual([0, 0, 0, 0]);
  });

  it("is written once the worker computes a run the page stopped, and for no other run", async () => {
    const frame = connectedFrame(PLAIN_POLICY);
    const its = word();
    const worker = await started(frame, "w", [its]);
    for (const id of [1, 2, 3, 4])
      frame.tell({ type: "run", worker: "w", id, items: 1, lines: 1, length: 1 });
    const stopped = (id: number) => frame.tell({ type: "interrupt", worker: "w", id });
    /** Whether the word is written while the worker says that it computes `id`. */
    const interrupted = async (id: number) => {
      Atomics.store(its, 1, id);
      Atomics.store(its, 0, 0);
      await new Promise((r) => setTimeout(r, 50));
      return Atomics.exchange(its, 0, 0) === 2;
    };
    // Both wait behind the run 1, or the worker has not read them yet.
    stopped(3);
    stopped(2);
    expect(await interrupted(1)).toBe(false);
    expect(await interrupted(2)).toBe(true);
    // Once, so the run can end in its own way; and what has no name is no run.
    expect(await interrupted(2)).toBe(false);
    expect(await interrupted(0)).toBe(false);
    // A loop that posts a message for each line leaves the timer no turn: seen with the message.
    Atomics.store(its, 1, 3);
    worker.say(JSON.stringify({ method: "playground/progress", params: { request: 3 } }));
    expect(Atomics.exchange(its, 0, 0)).toBe(2);
    // An answer ends it: the page that has not read it yet stops nothing.
    worker.say(JSON.stringify(success(1, null)));
    stopped(1);
    expect(await interrupted(1)).toBe(false);
    expect(await interrupted(4)).toBe(false);
    // With its worker, the frame's looks for a stopped run end too.
    const load = vi.spyOn(Atomics, "load");
    stopped(2);
    await vi.waitFor(() => expect(load.mock.calls.length).toBeGreaterThan(2));
    frame.tell({ type: "stop", worker: "w" });
    await vi.waitFor(() => expect(worker.stopped).toBe(true));
    load.mockClear();
    await new Promise((r) => setTimeout(r, 50));
    expect(load).not.toHaveBeenCalled();
    load.mockRestore();
  });

  it("never shows an interrupt to the run after the stopped one, whenever the worker goes on to it", async () => {
    const { load, store, compareExchange } = Atomics;
    const real = { load, store, compareExchange };
    /** Whether the run 2 could read an interrupt, if the worker goes on to it before the frame's `nth` step. */
    const reaches = async (nth: number) => {
      const frame = connectedFrame(PLAIN_POLICY);
      const its = word();
      const worker = await started(frame, "w", [its]);
      for (const id of [1, 2])
        frame.tell({ type: "run", worker: "w", id, items: 1, lines: 1, length: 1 });
      let steps = 0;
      let read = false;
      const spies = (["load", "store", "compareExchange"] as const).map((name) =>
        vi.spyOn(Atomics, name).mockImplementation(((...given: unknown[]) => {
          // As docs/protocol.md §4.4 has a worker go on to its next run.
          if (steps++ === nth) {
            real.store(its, 1, 0);
            real.store(its, 0, 0);
            real.store(its, 1, 2);
          }
          const gave = (real[name] as (...given: unknown[]) => unknown)(...given);
          read ||= real.load(its, 1) === 2 && real.load(its, 0) !== 0;
          return gave;
        }) as never),
      );
      frame.tell({ type: "interrupt", worker: "w", id: 1 });
      await vi.waitFor(() => expect(steps).toBeGreaterThan(1));
      // The frame looks again until the run 1 was interrupted.
      worker.say("null");
      worker.say("null");
      for (const spy of spies) spy.mockRestore();
      frame.tell({ type: "stop", worker: "w" });
      await vi.waitFor(() => expect(worker.stopped).toBe(true));
      return read;
    };
    for (const nth of [0, 1, 2, 3]) expect([nth, await reaches(nth)]).toEqual([nth, false]);
  });
});
