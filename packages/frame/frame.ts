/**
 * The sandbox frame's script (docs/plan.md D5–D6). A page loads the frame
 * document in an `<iframe sandbox="allow-scripts">`; this script is the
 * document's one inline script, allowed by its hash.
 *
 * - It runs only sandboxed: `self.origin` must be "null" (opaque), and there
 *   must be a parent.
 * - It says `listening` to its parent, takes one `connect` with a
 *   MessagePort, and from then on talks only on that port.
 * - It starts each of the package's workers from a blob: URL holding the
 *   bootstrap and the world (./bootstrap.ts, ./world.ts), and hands it the
 *   files the page sent.
 * - It relays strings between page and worker, and says what happened to
 *   each worker. Every message from the page is checked (./messages.ts).
 * - It gathers what a run's worker prints and hands it on together, and stops a
 *   worker that sends more for a run than the page lets it (docs/plan.md D133).
 *   The message that goes past is handed on: the page counts the same, ends the
 *   run and tells the worker, which may stop by itself (D186). One that sends
 *   more for that run is stopped here, for a page that draws after each message
 *   hardly gets to its own count while a loop posts one a line.
 * - It stops a worker that sends more than `MAX_OTHERS` messages with no item in a second, or more
 *   characters in them than `./others.ts` lets it (docs/plan.md D180, D240): behind a loop of them,
 *   neither the page's word to stop it nor the reader's press gets its turn. So it does one that sends more than
 *   `MAX_VALUES` values that are no string: how large one is, nobody knows before it is read. And one that hands
 *   over a port, at the first: its bootstrap lets none through.
 * - Of a message longer than one may be it tells the page the length, and which request it answers if it
 *   begins as an answer, and not the text (D240).
 * - It writes a worker's interrupt word when the page stops a run (docs/plan.md
 *   D165) and the worker says, in the same word, that it computes that run: 2,
 *   in a word that only this worker and the frame hold. What the worker says
 *   there is compared and goes nowhere.
 * - It compiles the WebAssembly its workers ask for from the files it holds,
 *   and keeps each Module under the sha256 of its bytes for as long as the
 *   frame lives (docs/plan.md D161): a worker started again compiles nothing
 *   twice. One frame serves one engine (D113), so no package reaches another's.
 * - It passes a worker's request for a lazy file on to the page (docs/plan.md D189): only for a path
 *   that the worker's start named as lazy, once until the page answers, and never again once the
 *   file came.
 * - It answers the page's question whether it still lives (docs/plan.md D231).
 * - It hands the last picture of a run's canvas (docs/plan.md D203) from the worker to the frame that shows
 *   it, on a port of its own: one for each run, and none once the run is answered.
 * - It unpacks the files that the page asks it to (`./unpack.ts`).
 */
import { MAX_CANVAS_PIXELS } from "../protocol/canvas-pixels.ts";
import { isResponse } from "../protocol/jsonrpc.ts";
import { linesIn } from "../protocol/lines.ts";
import {
  array,
  type Infer,
  instance,
  is,
  literal,
  number,
  object,
  optional,
  string,
  union,
} from "../protocol/schema.ts";
import { bootstrap } from "./bootstrap.ts";
import { MAX_FAILURE } from "./failure.ts";
import {
  answeredIn,
  connect,
  FRAME_PROTOCOL,
  type FromFrame,
  MAX_ADDRESS,
  MAX_TEXT,
  policyOf,
  toFrame,
} from "./messages.ts";
import { Others, TOO_MANY } from "./others.ts";
import { networkOf } from "../sandbox/network/policy.ts";
import { Unpacking } from "./unpack.ts";
import { installWorld } from "./world.ts";

/**
 * Strict, which a function's own text does not say: from a sloppy function the package could reach
 * the one that called its code (`caller`, a stack's call sites), and so speak on the control port.
 */
const WORKER_SOURCE = `"use strict";\n(${bootstrap.toString()})(${installWorld.toString()});\n`;

/** A request's number on a worker's control port: its bootstrap counts them. */
const askId = number({ integer: true, minimum: 1, maximum: Number.MAX_SAFE_INTEGER });

/** A request for one of the worker's lazy files (D189), by its path. */
const fileAsk = object(
  { type: literal("file"), path: string({ maxLength: 4096 }) },
  { strict: true },
);

/**
 * A running worker's word that it failed (D233): the bootstrap's, in the order of the package's
 * messages. The package can send one itself, as it can throw what it likes.
 */
const crashed = object(
  { type: literal("crashed"), message: string(), stack: optional(string()) },
  { strict: true },
);

/** Any request for a Module: each is answered, with `null` when the frame cannot serve it. */
const moduleAsk = object({ type: literal("module"), id: askId });

/** `WebAssemblyCompileOptions`, as far as a request may carry them: the bootstrap asks with no other. */
const compileOptions = optional(
  object(
    {
      builtins: optional(array(string({ maxLength: 64 }), { maxItems: 16 })),
      importedStringConstants: optional(union([string({ maxLength: 1024 }), literal(null)])),
    },
    { strict: true },
  ),
);

/**
 * A request for the frame's compilation, with these options, of one of the worker's files: named
 * by its path, or by the worker's `bytes` (transferred, and given back with the answer). The frame
 * hashes the bytes itself: a worker of a sandboxed frame is no secure context in every browser, so
 * it may have no `crypto.subtle`.
 */
const moduleRequest = union([
  object(
    {
      type: literal("module"),
      id: askId,
      file: string({ maxLength: 4096 }),
      options: compileOptions,
    },
    { strict: true },
  ),
  object(
    {
      type: literal("module"),
      id: askId,
      bytes: instance(ArrayBuffer, "ArrayBuffer"),
      options: compileOptions,
    },
    { strict: true },
  ),
]);
type ModuleRequest = Infer<typeof moduleRequest>;
type CompileOptions = ModuleRequest["options"];

/** The last picture of a run's canvas (D203), as the worker's bootstrap hands it over. */
const lastPicture = object(
  {
    type: literal("picture"),
    id: askId,
    picture: instance((globalThis.ImageBitmap ?? class {}) as typeof ImageBitmap, "ImageBitmap"),
  },
  { strict: true },
);

/** The most requests of one worker the frame serves at once; more are answered `null`. */
const MAX_ASKED = 64;

/**
 * The most messages of one worker in a second that hold no item of a run (docs/protocol.md §4.5),
 * but for the empty list that says that one begins.
 */
const MAX_OTHERS = 5000;

/**
 * The most values that are no string of one worker, as long as it lives, but for pictures, which are small to read
 * (`lastPicture`). The protocol has one: the bootstrap's word that the worker failed, which ends it.
 */
const MAX_VALUES = 3;

/**
 * How long the frame gathers a run's items before it hands them on, in milliseconds: longer the
 * more there are, by 10 ms for each thousand, as the page's drawing takes longer too.
 */
const gatherMs = (sent: number): number => 40 + sent / 100;

/** What a run may still send, and the items it sent. */
interface Left {
  items: number;
  lines: number;
  length: number;
  sent: number;
  /** Whether a list came for it, and whether the last one was empty and not the first. */
  begun: boolean;
  idle: boolean;
  /** Whether it went past what it may send. */
  over: boolean;
  /** Whether a message too long to be read is taken for its own (D240): one for each run. */
  long: boolean;
  /** Where its canvas's last picture goes, until it went (D203). */
  last?: MessagePort | undefined;
}

/** A policy that lets the frame compile WebAssembly: `wasm` and `eval`, not `plain`. */
const COMPILES = /(?:^|;)\s*script-src\s[^;]*'(?:wasm-)?unsafe-eval'/;

/** One Module the frame compiled from a file it holds, filed under the sha256 of its bytes. */
interface Compiled {
  size: number;
  /** The compile options it was made with, as `optionsKey` writes them. */
  options: string;
  module: WebAssembly.Module;
}

interface Compiling {
  key: string;
  module: Promise<WebAssembly.Module | undefined>;
  filed: Promise<void>;
}

interface Running {
  worker: Worker;
  /** The frame's end of the port its bootstrap talks on. */
  control: MessagePort;
  ready: boolean;
  url: string;
  /** The files the worker got, by path: the only bytes the frame compiles for it. */
  paths: Map<string, Blob>;
  /** The same, each once. */
  files: Blob[];
  /** Its lazy files that did not come yet, by path: whether the page was asked for one (D189). */
  lazy: Map<string, boolean>;
  /**
   * The files the frame compiles or compiled for it, each once per options: the options' key,
   * the Module (undefined when it did not compile), and when it is filed.
   */
  tried: Map<Blob, Compiling>;
  /** The sha256 of each file the frame hashed for it. */
  hashes: Map<Blob, Promise<string>>;
  /** Its requests the frame serves now. */
  asking: number;
  /** The runs it was sent and has not answered: what each may still send. */
  runs: Map<number, Left>;
  /** Messages gathered for the page, their length, when it was last handed some, and the timer. */
  gathered: string[];
  length: number;
  handed: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** How many messages came since `since`, a second ago at most, that `MAX_OTHERS` counts. */
  others: number;
  since: number;
  /** How many values that are no string came (D240). */
  values: number;
  /** Its interrupt word, made by its bootstrap before the package's code ran (D165). */
  word: Int32Array | undefined;
  /** The runs the page stopped, each until it was interrupted or answered, and the timer for them. */
  stopped: Set<number>;
  looking: ReturnType<typeof setTimeout> | undefined;
}

/** What the frame stores in a worker's word: SIGINT's number, as Pyodide reads it. */
const INTERRUPT = 2;

/** How often the frame looks whether a worker has come to a run that was stopped, in ms. */
const LOOK_MS = 10;

/**
 * An interrupt word as the bootstrap makes one: two elements, shared with the worker, from the start
 * of their buffer. Told by what its buffer is not: a frame may hold shared memory and have no
 * `SharedArrayBuffer` (WebKit's).
 */
const isWord = (word: unknown): word is Int32Array =>
  word instanceof Int32Array &&
  word.length === 2 &&
  word.byteOffset === 0 &&
  !(word.buffer instanceof ArrayBuffer);

/**
 * Stores the interrupt in `word` if the worker computes `run`; whether it did. Both elements are
 * compared and written as one: a worker that goes on to its next run meanwhile never sees it.
 */
function interrupted(word: Int32Array, run: number): boolean {
  const shared = new BigInt64Array(word.buffer, 0, 1);
  const whole = new BigInt64Array(1);
  const halves = new Int32Array(whole.buffer);
  const was = Atomics.load(shared, 0);
  whole[0] = was;
  if (halves[1] !== run) return false;
  halves[0] = INTERRUPT;
  return Atomics.compareExchange(shared, 0, was, whole[0]) === was;
}

/**
 * Interrupts a worker that computes a run the page stopped (docs/plan.md D165). Which run it computes
 * the worker says at index 1 of its word: a message, the page's or the worker's, may come late, and
 * would end the run after it. A stopped run may wait behind another or for a line, or the worker has
 * not read it yet: so the frame looks again, with each message of the worker and by a timer (which
 * a loop that posts gives no turn), until the run was interrupted or answered.
 */
function interruptStopped(running: Running): void {
  const { word, stopped } = running;
  if (word === undefined) return;
  const run = Atomics.load(word, 1);
  if (stopped.has(run) && interrupted(word, run)) {
    stopped.delete(run);
    Atomics.notify(word, 0);
  }
  clearTimeout(running.looking);
  running.looking = stopped.size > 0 ? setTimeout(interruptStopped, LOOK_MS, running) : undefined;
}

/**
 * Hands the last picture of a run's canvas to the frame that shows it, if `said` is one (D203): one for each
 * run, which has a canvas and is not answered, of no more pixels than a canvas may have. False for what is no picture.
 */
function keepPicture({ runs }: Running, said: unknown): boolean {
  if (!is(lastPicture, said)) return false;
  const { id, picture } = said;
  const left = runs.get(id);
  if (left?.last && picture.width * picture.height <= MAX_CANVAS_PIXELS) {
    left.last.postMessage(picture, [picture]);
    left.last = undefined;
  } else picture.close();
  return true;
}

/** The run `id` is over: the frame that shows its canvas gets no picture any more (D203). False for none. */
function runOver({ runs, stopped }: Running, id: number): boolean {
  runs.get(id)?.last?.postMessage(null);
  stopped.delete(id);
  return runs.delete(id);
}

/** What costs next to nothing to receive, however much it holds: bytes, the interrupt word, and a Module, which is refused. */
const CHEAP = [ArrayBuffer, Int32Array, globalThis.WebAssembly?.Module ?? ArrayBuffer];

/** How deep what a bootstrap says on the control port goes: a request's options, and their list. */
const DEEPEST = 3;

/**
 * How many characters `said` holds, and one more for each of its values. The bootstrap bounds what it says
 * (./bootstrap.ts); this stands behind it: what goes deeper than its own, or is of another kind than a plain object or
 * a list (a `Map` hides what it holds), counts as the longest text.
 */
function charactersIn(said: unknown, depth = 0): number {
  if (typeof said === "string") return 1 + said.length;
  if (typeof said !== "object" || said === null) return 1;
  if (CHEAP.some((kind) => said instanceof kind)) return 1;
  const plain = Array.isArray(said) || Object.getPrototypeOf(said) === Object.prototype;
  if (!plain || depth > DEEPEST) return MAX_TEXT;
  let length = 1;
  for (const value of Object.values(said)) length += charactersIn(value, depth + 1);
  return length;
}

/**
 * Takes the items a worker sent off what their run may send, and returns what is left of it;
 * `answer` for a run's answer, undefined for any other message. It reads the items' messages as the page does: a request's id in
 * `request`, and the list `items`. A run is over for the count once the worker answered it with what
 * the page takes for an answer. What is wrong or too long is the page's to refuse.
 */
function counted(running: Running, text: string): Left | "answer" | undefined {
  const { runs } = running;
  if (runs.size === 0) return undefined;
  let said: { params?: { request?: unknown; items?: unknown } };
  try {
    said = JSON.parse(text) ?? {};
  } catch {
    return undefined;
  }
  // It handed over no picture of its canvas, and one that comes later is none (D203).
  if (isResponse(said)) return runOver(running, said.id as number) ? "answer" : undefined;
  const items = said.params?.items;
  const left = runs.get(said.params?.request as number);
  if (left === undefined || !Array.isArray(items)) return undefined;
  left.idle = left.begun && items.length === 0;
  left.begun = true;
  left.items -= items.length;
  left.lines -= linesIn(items);
  left.length -= text.length;
  left.sent += items.length;
  return left;
}

const optionsKey = (options: CompileOptions): string =>
  JSON.stringify([options?.builtins ?? [], options?.importedStringConstants ?? null]);

const hex = (digest: ArrayBuffer): string =>
  Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");

export function serve(frame: Window): void {
  // Not sandboxed, or not in a page: run nothing.
  if (frame.origin !== "null" || frame.parent === frame) return;
  const parent = frame.parent;
  // What the frame's own document lets its programs reach: the world passes `fetch` on for these.
  const policy = policyOf(frame.document);
  const network = networkOf(policy);
  // Whether this frame may compile WebAssembly, and hash what it compiles (a secure context).
  const compiles = COMPILES.test(policy) && globalThis.crypto?.subtle !== undefined;
  const workers = new Map<string, Running>();
  /** What the workers may still send that belongs to no run (D240). */
  const others = new Others<Running>();
  let port: MessagePort | undefined;

  // The frame's compilations (D161): one per file, the last options it was asked with. They go
  // with the frame: the page removes it when the engine closes or needs another policy.
  const compiled = new Map<string, Compiled>();
  /** Compilations under way, by size and options: a request for the same waits for them. */
  const compiling = new Map<string, Promise<void>>();

  /** The sha256 (hex) of a held file's bytes, hashed once per worker. */
  const hashOf = (running: Running, blob: Blob) => {
    let hash = running.hashes.get(blob);
    if (hash === undefined) {
      hash = blob.arrayBuffer().then(async (b) => hex(await crypto.subtle.digest("SHA-256", b)));
      running.hashes.set(blob, hash);
    }
    return hash;
  };

  /**
   * Compiles the worker's files of `size` that the frame has not compiled for it with these
   * options, each filed under the sha256 of its bytes; one that does not compile files nothing.
   * With `wanted`, only a file whose bytes hash to it, after hashing; without, each compiles
   * first and is hashed after.
   */
  const compileHeld = async (
    running: Running,
    size: number,
    options: CompileOptions,
    key: string,
    wanted?: string,
  ) => {
    const todo = running.files.filter((b) => b.size === size && running.tried.get(b)?.key !== key);
    await Promise.all(
      todo.map(async (blob) => {
        if (wanted !== undefined && (await hashOf(running, blob).catch(() => "")) !== wanted)
          return;
        await compileOne(running, blob, options, key).filed;
      }),
    );
  };

  /**
   * Compiles one held file with these options, once per worker, and files it under its sha256,
   * hashed once it compiled: the Module is there before it is filed, and a first start's
   * compilation shares the processor with no hash.
   */
  const compileOne = (
    running: Running,
    blob: Blob,
    options: CompileOptions,
    key: string,
  ): Compiling => {
    const tried = running.tried.get(blob);
    if (tried?.key === key) return tried;
    const module = WebAssembly.compileStreaming(
      new Response(blob, { headers: { "Content-Type": "application/wasm" } }),
      options,
    ).then(
      (made) => made,
      // Not WebAssembly, or not with these options: the worker compiles it itself.
      () => undefined,
    );
    const filed = module.then(async (made) => {
      if (made === undefined) return;
      const sha256 = await hashOf(running, blob).catch(() => undefined);
      if (sha256 !== undefined)
        compiled.set(sha256, { size: blob.size, options: key, module: made });
    });
    const compiling = { key, module, filed };
    running.tried.set(blob, compiling);
    return compiling;
  };

  /** The Module filed under `sha256` for bytes of `size` and these options, if any. */
  const found = (sha256: string, size: number, key: string) => {
    const c = compiled.get(sha256);
    return c !== undefined && c.size === size && c.options === key ? c.module : undefined;
  };

  /**
   * The Module for one of the worker's files, by its path: the one filed under the file's sha256,
   * else compiled now. A first start waits for no hash.
   */
  const moduleOfFile = async (running: Running, blob: Blob, options: CompileOptions) => {
    const key = optionsKey(options);
    const filed = [...compiled.values()].some((c) => c.size === blob.size && c.options === key);
    if (filed) {
      const known = found(await hashOf(running, blob), blob.size, key);
      if (known !== undefined) return known;
    }
    return compileOne(running, blob, options, key).module;
  };

  /**
   * The Module for a worker's bytes: the one filed under their sha256, compiled from the worker's
   * own files if need be. Meanwhile, unless one of that size is filed already (a worker started
   * again), the frame compiles what it holds of that size: a first start waits for no hash.
   */
  const moduleOfBytes = async (running: Running, bytes: ArrayBuffer, options: CompileOptions) => {
    const size = bytes.byteLength;
    // No file of the worker's has that size: nothing to hash.
    if (!running.files.some((b) => b.size === size)) return undefined;
    const key = optionsKey(options);
    const under = `${size} ${key}`;
    const filed = [...compiled.values()].some((c) => c.size === size && c.options === key);
    let begun = filed ? undefined : compiling.get(under);
    if (!filed && begun === undefined) {
      const made = compileHeld(running, size, options, key);
      compiling.set(under, made);
      void made.then(() => {
        if (compiling.get(under) === made) compiling.delete(under);
      });
      begun = made;
    }
    const sha256 = hex(await crypto.subtle.digest("SHA-256", bytes));
    await begun;
    if (found(sha256, size, key) === undefined)
      await compileHeld(running, size, options, key, sha256);
    return found(sha256, size, key);
  };

  const moduleFor = (running: Running, request: ModuleRequest) => {
    if ("bytes" in request) return moduleOfBytes(running, request.bytes, request.options);
    const blob = running.paths.get(request.file);
    return blob === undefined ? undefined : moduleOfFile(running, blob, request.options);
  };

  /** A worker's request for a Module, from its bootstrap (./bootstrap.ts): always answered. */
  const onAsk = async (running: Running, data: unknown, control: MessagePort) => {
    if (!is(moduleAsk, data)) return;
    const bytes = (data as { bytes?: unknown }).bytes;
    const answer = (module: WebAssembly.Module | null) =>
      bytes instanceof ArrayBuffer
        ? control.postMessage({ type: "module", id: data.id, module, bytes }, [bytes])
        : control.postMessage({ type: "module", id: data.id, module });
    if (!compiles || !is(moduleRequest, data) || running.asking >= MAX_ASKED) return answer(null);
    running.asking++;
    try {
      answer((await moduleFor(running, data)) ?? null);
    } catch {
      answer(null);
    } finally {
      running.asking--;
    }
  };

  const tell = (message: FromFrame) => port?.postMessage(message);
  /** The files that the page has unpacked here (docs/plan.md D19). */
  const unpacking = new Unpacking(tell);

  /** Tells the page that a worker failed, or did not start, and why: what it said, and its stack if it gave one. */
  const tellFailed = (
    type: "failed" | "unavailable",
    worker: string,
    message: unknown,
    stack?: unknown,
  ) =>
    tell({
      type,
      worker,
      message: String(message).slice(0, MAX_FAILURE),
      ...(typeof stack === "string" ? { stack: stack.slice(0, MAX_FAILURE) } : {}),
    });

  /** Hands on what was gathered of a worker. */
  const handOn = (id: string, running: Running) => {
    clearTimeout(running.timer);
    running.timer = undefined;
    const messages = running.gathered;
    if (messages.length === 0) return;
    running.handed = performance.now();
    running.gathered = [];
    running.length = 0;
    tell({ type: "messages", worker: id, messages });
  };

  const stop = (id: string) => {
    const running = workers.get(id);
    if (!running) return;
    clearTimeout(running.timer);
    clearTimeout(running.looking);
    running.worker.terminate();
    // A loop's messages keep coming for as long as the browser takes: with no listener they cost less.
    running.worker.onmessage = null;
    URL.revokeObjectURL(running.url);
    workers.delete(id);
    others.leave(running);
  };

  /** Stops a worker for what it sent, and tells the page why. */
  const past = (id: string, running: Running, message: string) => {
    handOn(id, running);
    stop(id);
    tell({ type: "past", worker: id, message });
  };

  /** Counts a message that holds no item of a run. True past what a worker may send: it is stopped then. */
  const floods = (id: string, running: Running, length: number): boolean => {
    const now = performance.now();
    if (now - running.since >= 1000) {
      running.since = now;
      running.others = 0;
    }
    if (++running.others > MAX_OTHERS)
      past(id, running, `it sent more than ${MAX_OTHERS} messages in a second`);
    else if (!others.take(running, length)) past(id, running, TOO_MANY);
    else return false;
    return true;
  };

  /** Whether a message goes unread: the worker is stopped already, or is now, since a port came with it (D240). */
  const unread = (id: string, running: Running, { ports }: MessageEvent): boolean => {
    if (workers.get(id) !== running) return true;
    if (ports.length === 0) return false;
    past(id, running, "it handed over a MessagePort");
    return true;
  };

  const start = (
    id: string,
    entry: string,
    module: boolean,
    files: Record<string, Blob>,
    lazy: readonly string[] = [],
    interrupt = false,
  ) => {
    stop(id);
    const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: "text/javascript" }));
    let worker: Worker;
    try {
      worker = new Worker(url, { type: module ? "module" : "classic", name: id });
    } catch (error) {
      URL.revokeObjectURL(url);
      tellFailed("unavailable", id, error);
      return;
    }
    const { port1: control, port2 } = new MessageChannel();
    const running: Running = {
      worker,
      control,
      ready: false,
      url,
      paths: new Map(Object.entries(files)),
      files: [...new Set(Object.values(files))],
      lazy: new Map(lazy.map((path) => [path, false])),
      tried: new Map(),
      hashes: new Map(),
      asking: 0,
      runs: new Map(),
      gathered: [],
      others: 0,
      since: performance.now(),
      values: 0,
      length: 0,
      handed: -Infinity,
      timer: undefined,
      word: undefined,
      stopped: new Set(),
      looking: undefined,
    };
    workers.set(id, running);
    others.join(running);
    // A worker started again: its files of a size the frame compiled are hashed now, one after
    // another, while it boots, so that its requests find their Modules without waiting.
    if (compiles) {
      const sizes = new Set([...compiled.values()].map((c) => c.size));
      let next = Promise.resolve();
      for (const blob of running.files)
        if (sizes.has(blob.size))
          next = next.then(() =>
            hashOf(running, blob).then(
              () => undefined,
              () => undefined,
            ),
          );
    }
    control.onmessage = (event: MessageEvent) => {
      if (unread(id, running, event) || floods(id, running, charactersIn(event.data))) return;
      const said = event.data as {
        type?: unknown;
        message?: unknown;
        stack?: unknown;
        what?: unknown;
        word?: unknown;
      };
      if (said.type === "module") void onAsk(running, event.data, control);
      else if (is(fileAsk, event.data)) {
        const { path } = event.data;
        if (running.lazy.get(path) !== false) return;
        running.lazy.set(path, true);
        tell({ type: "wants", worker: id, path });
      } else if (said.type === "interrupt") {
        if (interrupt && isWord(said.word)) running.word ??= said.word;
      } else if (said.type === "ready") {
        running.ready = true;
        tell({ type: "started", worker: id });
      } else if (said.type === "unavailable" && !running.ready) {
        tellFailed("unavailable", id, said.message, said.stack);
        stop(id);
      } else if (said.type === "refused") {
        tell({ type: "refused", worker: id, what: String(said.what).slice(0, MAX_ADDRESS) });
      }
    };
    worker.onmessage = (event: MessageEvent) => {
      if (unread(id, running, event)) return;
      const text: unknown = event.data;
      if (typeof text !== "string") {
        if (floods(id, running, 0) || keepPicture(running, text)) return;
        if (++running.values > MAX_VALUES)
          past(id, running, `it sent more than ${MAX_VALUES} values that are no string`);
        else if (is(crashed, text)) {
          handOn(id, running);
          tellFailed(running.ready ? "failed" : "unavailable", id, text.message, text.stack);
          // Its word that it runs is still on its way.
          if (!running.ready) stop(id);
        }
        return;
      }
      const { length } = text;
      if (length > MAX_TEXT) {
        // Whose it is, only its text says, of which nobody reads more than how it begins. It counts as one of the longest that belong
        // to no run, but for one of each run that goes on.
        const its = [...running.runs.values()].find(({ long }) => !long);
        if (its) its.long = true;
        else if (floods(id, running, MAX_TEXT)) return;
        handOn(id, running);
        const answers = answeredIn(text);
        if (answers !== undefined) runOver(running, answers);
        tell({
          type: "too-long",
          worker: id,
          length,
          ...(answers === undefined ? {} : { answers }),
        });
        return;
      }
      const its = counted(running, text);
      const left = its === "answer" ? undefined : its;
      if (its !== "answer" && (!left || left.idle) && floods(id, running, length)) return;
      if (running.stopped.size > 0) interruptStopped(running);
      if (left === undefined) {
        // In order: what was gathered goes first.
        handOn(id, running);
        tell({ type: "message", worker: id, message: text });
        return;
      }
      // The page takes them in one turn: no more together than one message may carry.
      if (running.length + text.length > MAX_TEXT) handOn(id, running);
      running.gathered.push(text);
      running.length += text.length;
      const over = left.items < 0 || left.lines < 0 || left.length < 0;
      const wait = gatherMs(left.sent);
      // A loop leaves the timer no turn, so the time is looked at with each message too.
      if (over || performance.now() - running.handed >= wait) handOn(id, running);
      else running.timer ??= setTimeout(() => handOn(id, running), wait);
      // A first empty list says that the run begins (docs/protocol.md §4.4): its first items wait for nothing.
      if (left.sent === 0 && !left.idle) running.handed = -Infinity;
      if (!over) return;
      // The page ends the run by its own count, at the message that goes past. A worker that sends
      // more of it is stopped.
      if (!left.over) {
        left.over = true;
        return;
      }
      past(id, running, "it sent more for a run than it may");
    };
    worker.onerror = (event: ErrorEvent) => {
      event.preventDefault();
      // The worker says its errors itself, with their stack, and prevents this event: this is one it
      // could not, as of a script that the browser does not read.
      if (workers.get(id) !== running) return;
      const message = event.message || "the worker failed";
      handOn(id, running);
      if (running.ready) tellFailed("failed", id, message);
      else {
        tellFailed("unavailable", id, message);
        stop(id);
      }
    };
    worker.postMessage(
      {
        type: "boot",
        files,
        lazy,
        entry,
        module,
        network,
        compiles,
        interrupt,
        control: port2,
      },
      [port2],
    );
  };

  const onPage = (event: MessageEvent) => {
    const data: unknown = event.data;
    if (!is(toFrame, data)) return;
    switch (data.type) {
      case "start":
        start(data.worker, data.entry, data.module, data.files, data.lazy, data.interrupt);
        break;
      case "file":
      case "no-file": {
        const running = workers.get(data.worker);
        // Only what the worker waits for: one started again meanwhile asks for itself.
        if (running?.lazy.get(data.path) !== true) break;
        if (data.type === "no-file") running.lazy.set(data.path, false);
        else {
          running.lazy.delete(data.path);
          running.paths.set(data.path, data.file);
          running.files.push(data.file);
        }
        const answer = data.type === "file" ? { file: data.file } : { message: data.message };
        running.control.postMessage({ type: "file", path: data.path, ...answer });
        break;
      }
      case "run": {
        const { items, lines, length } = data;
        const said = { sent: 0, begun: false, idle: false, over: false, long: false };
        workers.get(data.worker)?.runs.set(data.id, { items, lines, length, ...said });
        break;
      }
      case "send":
        workers.get(data.worker)?.worker.postMessage(data.message);
        break;
      case "interrupt": {
        const running = workers.get(data.worker);
        if (!running?.runs.has(data.id)) break;
        running.stopped.add(data.id);
        interruptStopped(running);
        break;
      }
      case "canvas": {
        // For a run that goes on: one that is over has nobody to draw on it.
        const { id, canvas, last } = data;
        const running = workers.get(data.worker);
        const left = running?.runs.get(id);
        if (running && left && !left.last) {
          left.last = last;
          running.control.postMessage({ type: "canvas", id, canvas }, [canvas]);
        } else last.postMessage(null);
        break;
      }
      case "stop":
        stop(data.worker);
        break;
      case "alive":
        tell(data);
        break;
      case "unpack":
        unpacking.ask(data);
        break;
    }
  };

  frame.addEventListener("message", (event: MessageEvent) => {
    if (port || event.source !== parent) return;
    if (!is(connect, event.data) || event.ports.length !== 1) return;
    port = event.ports[0] as MessagePort;
    port.onmessage = onPage;
  });
  parent.postMessage({ type: "listening", protocol: FRAME_PROTOCOL, policy }, "*");
}
