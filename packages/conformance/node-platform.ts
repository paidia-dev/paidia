/**
 * Makes a Node.js worker thread the worker of a browser's sandbox frame, as far as a package can
 * tell (docs/plan.md D234). It has what such a worker has and a thread lacks: its events,
 * `postMessage`, `Worker`, and `import()` and `importScripts` of a `blob:` URL. It has no `process`, by
 * which a loader knows Node.js. And it refuses what the frame's policy refuses: a script comes from a
 * `blob:` URL, and `fetch` reaches no network.
 *
 * It is no wall. An honest package meets here what it meets in a browser; one that means harm finds its
 * way to Node.js, and has the rights of whoever started it. On a remote the jail contains it.
 *
 * A package's worker (./node-worker.ts) gets the package's world on top of it; a worker that one
 * starts (./node-nested.ts) has this alone, as in a browser. Where browsers differ, it is as strict
 * as the strictest: a module needs a JavaScript type, and a module worker does not start.
 */
import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { constants, runInThisContext } from "node:vm";
import {
  MessageChannel,
  type MessagePort,
  receiveMessageOnPort,
  type Transferable,
  Worker as Thread,
} from "node:worker_threads";
import type { Found, Line, Question } from "./node-blobs.ts";
import { type Stored, unpackedSync } from "./stored.ts";

/** The package's files as they lie on the disk. */
export interface PackageFiles {
  dir: string;
  /** The files' paths. */
  paths: string[];
  /** The paths of the parts a file is stored in. */
  parts: Record<string, string[]>;
  /** How a file is stored, if it is compressed. */
  encodings: Record<string, Stored>;
}

/** What every thread of one package's worker is given. */
export interface Shared {
  files: PackageFiles;
  /** Whether the frame is isolated: workers share memory (docs/plan.md D160). */
  isolated: boolean;
}

/** What a worker that another one starts is given (./node-nested.ts). */
export interface Nested extends Shared {
  /** Its script, and the URL it came from. */
  text: string;
  url: string;
  name: string;
  blobs: Line;
  /** What it and its starter say to each other. */
  line: MessagePort;
}

/** What it is sent. The ports are among what the message transferred. */
export interface Envelope {
  message: unknown;
  ports: MessagePort[];
}

/** What it says to the thread that started it. */
export type Told =
  | ({ type: "message" } & Envelope)
  /** An error that nothing in it caught. */
  | { type: "failed"; message: string; stack: string }
  /** What it tried to reach outside the package's files. */
  | { type: "refused"; what: string }
  | { type: "closed" };

export interface PlatformOptions extends Shared {
  /** `self.name`. */
  name?: string;
  /** The line to the thread that keeps the Blobs; without one, this thread starts it when it needs it. */
  blobs?: Line;
  /** What the worker posts. */
  post(message: unknown, transfer: readonly Transferable[]): void;
  close(): void;
  refused(what: string): void;
  /** An error or a rejection that nothing took. */
  failed(type: "error" | "unhandledrejection", error: unknown): void;
}

export interface Platform {
  /** The URL of one of the package's files. */
  urlOf(path: string): string;
  /** `importScripts` of one `blob:` URL. */
  importScripts(url: string): void;
  /** Runs a classic script. */
  run(text: string, url: string): void;
  /** Hands an event to the worker's listeners. Whether one prevented it. */
  tell(event: Event): boolean;
  /** Hands on an error that was caught here, as one that nothing caught. */
  uncaught(error: unknown): void;
}

/** What an error says, and its stack, as the sandbox frame's bootstrap reads them: the package makes what it throws. */
export const wordsOf = (error: unknown): { message: string; stack?: string } => {
  let message = "the worker failed";
  let stack: unknown;
  try {
    message = String(error);
    if (error instanceof Error) stack = error.stack;
  } catch {}
  return { message, ...(typeof stack === "string" && stack !== "" ? { stack } : {}) };
};

type Post = Transferable[] | { transfer?: Transferable[] } | undefined;
const transferOf = (given: Post): Transferable[] =>
  Array.isArray(given) ? given : (given?.transfer ?? []);

/** A message with the ports that it transfers, which its event names. */
export const envelope = (message: unknown, transfer: readonly Transferable[]): Envelope => ({
  message,
  ports: transfer.filter((it) => it instanceof globalThis.MessagePort) as unknown as MessagePort[],
});

export const messageEvent = ({ message, ports }: Envelope): Event =>
  new MessageEvent("message", { data: message, ports: ports as unknown as [] });

class ErrorEvent extends Event {
  readonly message: string;
  readonly error: unknown;
  readonly filename = "";
  readonly lineno = 0;
  readonly colno = 0;
  constructor(type: string, init: EventInit & { message?: string; error?: unknown } = {}) {
    super(type, init);
    this.message = init.message ?? "";
    this.error = init.error ?? null;
  }
}

/** Gives `on` the property `on<type>`: a listener from when it is first set, as in a browser. */
function handler(on: object, target: EventTarget, type: string) {
  let current: ((...of: unknown[]) => unknown) | null = null;
  let listens = false;
  const hear = (event: Event) => {
    if (type !== "error" || on !== globalThis || !(event instanceof ErrorEvent))
      return void current?.call(on, event);
    const { message, filename, lineno, colno, error } = event;
    // The global `onerror` alone takes the event apart, and says `true` to prevent it.
    if (current?.call(on, message, filename, lineno, colno, error) === true) event.preventDefault();
  };
  Object.defineProperty(on, `on${type}`, {
    configurable: true,
    enumerable: true,
    get: () => current,
    set(value: unknown) {
      current = typeof value === "function" ? (value as typeof current) : null;
      if (listens || current === null) return;
      listens = true;
      target.addEventListener(type, hear);
    },
  });
}

/**
 * Has each port give its messages one at a time, with a turn of everything else in between, much as in a browser.
 * Node.js takes up to 1000 from one port in a row. A program that computes in slices, and posts to itself after
 * each, would hear neither its page nor a timer meanwhile. The first listener of a port keeps what comes before its
 * turn from the others, and dispatches it again then: to those that listen by that time, once each, in order.
 */
function takeTurns(): void {
  const { prototype } = globalThis.MessagePort;
  const { addEventListener } = prototype;
  const later = setImmediate;
  /** What waits at each port that gave a message in this turn. */
  const ports = new WeakMap<MessagePort, MessageEvent[]>();
  /** The one whose turn it is. */
  let given: Event | undefined;
  const next = (port: MessagePort) => {
    const event = ports.get(port)?.shift();
    if (!event) return void ports.delete(port);
    later(next, port);
    given = event;
    port.dispatchEvent(event);
  };
  const first = function (this: MessagePort, event: MessageEvent) {
    if (event === given) return;
    const waiting = ports.get(this);
    if (waiting) {
      const { data, ports: sent } = event;
      event.stopImmediatePropagation();
      waiting.push(new MessageEvent("message", { data, ports: [...sent] }));
      return;
    }
    ports.set(this, []);
    later(next, this);
  };
  // Node.js's `onmessage` goes through it too. A listener that is there already is not added again.
  prototype.addEventListener = function (this: MessagePort, type: string, ...rest: unknown[]) {
    const add = addEventListener.bind(this) as (type: string, ...rest: unknown[]) => void;
    // Not by the way of Node.js's own `on()`, which marks its listeners with a symbol: they want what was posted, and
    // at once. What a thread prints comes so.
    const [, options] = rest;
    const node = Object.getOwnPropertySymbols(Object(options)).length > 0;
    if (type === "message" && !node) add(type, first);
    add(type, ...rest);
  };
}

/** A stack like a browser worker's, not Node.js's larger default. */
export const LIMITS = { stackSizeMb: 4 };

/** Beside this module, compiled (`.js`, the npm package) or not (`.ts`). */
export const beside = (name: string) =>
  new URL(`./${name}${import.meta.url.endsWith(".js") ? ".js" : ".ts"}`, import.meta.url);

/** The URLs of the package's files begin so, in every thread. */
const FILE = "blob:null/package/";
const JAVASCRIPT = /^(text|application)\/(x-)?(java|ecma)script\s*(;|$)/i;

export function installPlatform(options: PlatformOptions): Platform {
  const { files, isolated, refused } = options;
  const Memory = SharedArrayBuffer;
  const scope = globalThis as unknown as Record<string, unknown>;
  const node = process;

  // Its events.
  const target = new EventTarget();
  const tell = (event: Event) => !target.dispatchEvent(event);
  scope["addEventListener"] = target.addEventListener.bind(target);
  scope["removeEventListener"] = target.removeEventListener.bind(target);
  // A rejection's event of the package's own counts as a rejection, as in the sandbox frame (D233).
  scope["dispatchEvent"] = (event: Event) => {
    const goes = target.dispatchEvent(event);
    if (goes && event.type === "unhandledrejection")
      options.failed("unhandledrejection", (event as Event & { reason?: unknown }).reason);
    return goes;
  };
  for (const type of ["message", "error", "unhandledrejection"]) handler(globalThis, target, type);
  const uncaught = (error: unknown) => {
    const event = new ErrorEvent("error", {
      cancelable: true,
      message: `Uncaught ${wordsOf(error).message}`,
      error,
    });
    if (!tell(event)) options.failed("error", error);
  };
  node.on("uncaughtException", uncaught);
  node.on("unhandledRejection", (reason, promise) => {
    const event = new Event("unhandledrejection", { cancelable: true });
    if (!tell(Object.assign(event, { reason, promise })))
      options.failed("unhandledrejection", reason);
  });
  // The loader below has Node.js say that the constant is experimental: nothing its reader can act on.
  // Any other warning is said.
  const emitWarning = node.emitWarning.bind(node) as (
    warning: string | Error,
    ...rest: unknown[]
  ) => void;
  node.emitWarning = (warning: string | Error, ...rest: unknown[]) => {
    if (!String(warning).startsWith("vm.USE_MAIN_CONTEXT_DEFAULT_LOADER"))
      emitWarning(warning, ...rest);
  };

  // The object URLs, and what is at a URL.
  let line = options.blobs;
  const newLine = (join: (theirs: Line, transfer: Transferable[]) => void): Line => {
    const { port1, port2 } = new MessageChannel();
    const flag = new Int32Array(new Memory(4));
    join({ port: port2, flag }, [port2]);
    return { port: port1, flag };
  };
  const ownLine = (): Line => {
    line ??= newLine((theirs, transfer) => {
      const store = new Thread(beside("node-blobs"));
      store.unref();
      store.postMessage(theirs, transfer);
    });
    return line;
  };
  const tellStore = (question: Question, transfer: Transferable[] = []) =>
    ownLine().port.postMessage(question, transfer);
  const ask = (question: Question): Found | undefined => {
    const { port, flag } = ownLine();
    Atomics.store(flag, 0, 0);
    tellStore(question);
    Atomics.wait(flag, 0, 0);
    return receiveMessageOnPort(port)?.message as Found | undefined;
  };
  URL.createObjectURL = (blob) => {
    if (!(blob instanceof Blob)) throw new TypeError("createObjectURL: this is no Blob");
    const url = `blob:null/${randomUUID()}`;
    ask({ type: "keep", url, blob });
    return url;
  };
  URL.revokeObjectURL = (url) => {
    if (!url.startsWith(FILE)) tellStore({ type: "forget", url });
  };
  const urlOf = (path: string) => FILE + path.split("/").map(encodeURIComponent).join("/");
  const paths = new Map(files.paths.map((path) => [urlOf(path), path]));
  const find = (url: string): Found | undefined => {
    if (!url.startsWith(FILE)) return ask({ type: "read", url });
    const path = paths.get(url);
    if (path === undefined) return undefined;
    const pieces = (files.parts[path] ?? [path]).map((p) => readFileSync(join(files.dir, p)));
    const stored = pieces.length === 1 ? (pieces[0] as Buffer) : Buffer.concat(pieces);
    const how = files.encodings[path];
    const bytes = new Uint8Array(how ? unpackedSync(stored, how) : stored);
    return { bytes, type: /\.m?js$/.test(path) ? "text/javascript" : "application/octet-stream" };
  };

  // Its scripts and its modules.
  const run = (text: string, url: string) => {
    const importModuleDynamically = constants.USE_MAIN_CONTEXT_DEFAULT_LOADER;
    runInThisContext(text, { filename: url, importModuleDynamically });
  };
  const textOf = (url: string): string | undefined => {
    if (!url.startsWith("blob:")) return void refused(url);
    const found = find(url);
    return found && new TextDecoder().decode(found.bytes);
  };
  const importScripts = (url: string) => {
    if (!URL.canParse(url)) throw new DOMException(`${url} is not a valid URL`, "SyntaxError");
    const text = textOf(url);
    if (text === undefined) throw new DOMException(`${url} failed to load`, "NetworkError");
    run(text, url);
  };
  scope["importScripts"] = (...urls: unknown[]) => {
    for (const url of urls) importScripts(String(url));
  };
  registerHooks({
    resolve(url) {
      if (!URL.canParse(url)) throw new TypeError(`Failed to resolve module specifier '${url}'`);
      if (url.startsWith("blob:")) return { url, format: "module", shortCircuit: true };
      refused(url);
      throw new TypeError(`Failed to fetch dynamically imported module: ${url}`);
    },
    load(url) {
      const found = find(url);
      if (found !== undefined && JAVASCRIPT.test(found.type))
        return { format: "module", source: found.bytes, shortCircuit: true };
      const why = found ? ` (its type is '${found.type}', not text/javascript)` : "";
      throw new TypeError(`Failed to fetch dynamically imported module: ${url}${why}`);
    },
  });

  // The workers it starts.
  scope["Worker"] = class Worker extends EventTarget {
    #thread: Thread | undefined;
    #line: MessagePort | undefined;
    constructor(url: string | URL, given: { type?: string; name?: string } = {}) {
      super();
      for (const type of ["message", "error"]) handler(this, this, type);
      const from = String(url);
      if (!URL.canParse(from)) throw new DOMException(`${from} is not a valid URL`, "SyntaxError");
      const text = given.type === "module" ? undefined : textOf(from);
      if (text === undefined) {
        setTimeout(() => this.dispatchEvent(new Event("error", { cancelable: true })));
        return;
      }
      const blobs = newLine((line, transfer) => tellStore({ type: "join", line }, transfer));
      const { port1, port2 } = new MessageChannel();
      const thread = new Thread(beside("node-nested"), {
        workerData: {
          ...{ files, isolated, text, url: from, blobs, line: port2 },
          name: String(given.name ?? ""),
        } satisfies Nested,
        transferList: [blobs.port, port2],
        resourceLimits: LIMITS,
      });
      this.#thread = thread;
      this.#line = port1;
      const failed = (message: string, stack = message) => {
        const init = { cancelable: true, message };
        if (!this.dispatchEvent(new ErrorEvent("error", init))) return;
        // One that its Worker's listeners leave is this worker's too, as in a browser.
        if (!tell(new ErrorEvent("error", init)))
          options.failed("error", Object.assign(new Error(message), { name: "", stack }));
      };
      (port1 as unknown as EventTarget).addEventListener("message", (event) => {
        const told = (event as MessageEvent<Told>).data;
        if (this.#thread === undefined) return;
        if (told.type === "message") this.dispatchEvent(messageEvent(told));
        else if (told.type === "refused") refused(told.what);
        else if (told.type === "failed") failed(told.message, told.stack);
        else this.terminate();
      });
      thread.on("error", (error) => {
        if (this.#thread !== undefined) failed(`Uncaught ${error}`);
      });
    }
    postMessage(message: unknown, given?: Post) {
      const transfer = transferOf(given);
      this.#line?.postMessage(envelope(message, transfer), transfer);
    }
    terminate() {
      const thread = this.#thread;
      this.#thread = undefined;
      this.#line?.close();
      this.#line = undefined;
      void thread?.terminate();
    }
  };

  // The rest of its global scope.
  class WorkerGlobalScope extends EventTarget {
    static override [Symbol.hasInstance](it: unknown) {
      return it === globalThis;
    }
  }
  Object.assign(scope, {
    self: globalThis,
    name: options.name ?? "",
    crossOriginIsolated: isolated,
    WorkerGlobalScope,
    DedicatedWorkerGlobalScope: WorkerGlobalScope,
    ErrorEvent,
    reportError: uncaught,
    close: options.close,
    postMessage: (message: unknown, given?: Post) => options.post(message, transferOf(given)),
    fetch: (input: unknown) => {
      refused(input instanceof Request ? input.url : String(input));
      return Promise.reject(new TypeError("Failed to fetch"));
    },
  });
  takeTurns();
  const define = (on: object, name: string, value: unknown) =>
    Object.defineProperty(on, name, { value, configurable: true });
  // A loader looks for its directory there, and finds none.
  define(globalThis, "location", new URL("blob:null/worker"));
  define(Navigator.prototype, "userAgent", "Mozilla/5.0");
  // A loader that finds `process` takes Node.js's file system, not the world's `fetch`.
  define(globalThis, "process", undefined);
  // Node.js 22 reads its `fetch` when it is first asked for, and that needs `global`.
  void scope["Response"];
  for (const name of [
    // `Buffer` stays: Node.js's own `Response` takes it from there.
    ...["global", "setImmediate", "clearImmediate", "Storage", "localStorage", "sessionStorage"],
    // What the frame's policy forbids.
    ...["XMLHttpRequest", "WebSocket", "EventSource"],
    ...(isolated ? [] : ["SharedArrayBuffer"]),
  ])
    delete scope[name];
  // What it lacks in Chromium, where it is no secure context (D161).
  for (const name of ["subtle", "randomUUID"]) Reflect.deleteProperty(Crypto.prototype, name);

  // Node.js 24 may abort as a whole when a worker ends while it compiles from a stream.
  const whole = async (source: Response | PromiseLike<Response>) => {
    const response = await source;
    const type = response.headers.get("content-type");
    if (type !== "application/wasm") throw new TypeError(`a WebAssembly response of type ${type}`);
    return response.arrayBuffer();
  };
  WebAssembly.compileStreaming = async (source, options) =>
    WebAssembly.compile(await whole(source), options);
  WebAssembly.instantiateStreaming = async (source, imports, options) =>
    WebAssembly.instantiate(await whole(source), imports, options);

  return { urlOf, importScripts, run, tell, uncaught };
}
