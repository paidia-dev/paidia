/**
 * A package's worker in a Node.js worker thread, in the world the sandbox
 * frame gives it in a browser (../frame/world.ts): `self`, `postMessage`,
 * message events, a `location`, its own files and nothing else (no `process` either). No network:
 * `fetch` answers only the package's files, and `XMLHttpRequest`, `WebSocket` and
 * `EventSource` are taken away. A request the world refused is reported to
 * the kit, which fails the package on it. An error or a rejection that nothing catches is an event
 * the worker may take, as in a browser; one it leaves is reported, what it says and its stack apart,
 * and ends the worker.
 *
 * workerData: { dir, files: string[], lazy: string[] (read when the worker asks), parts: { [file]:
 * its parts' paths }, encodings: { [file]: how it is stored }, entry, module }.
 */
import { openAsBlob, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { runInThisContext } from "node:vm";
import { parentPort, workerData } from "node:worker_threads";
import { decodeBlob } from "../data/encoding.ts";
import { installWorld, type WorldScope } from "../frame/world.ts";

const { dir, files, lazy, parts, encodings, entry, module } = workerData as {
  dir: string;
  files: string[];
  lazy: string[];
  encodings: Record<string, "gzip">;
  parts: Record<string, string[]>;
  entry: string;
  module: boolean;
};
const port = parentPort;
if (!port) throw new Error("node-worker.ts runs as a worker thread");

const scope = globalThis as unknown as WorldScope & Record<string, unknown>;
scope["self"] = globalThis;
for (const name of ["XMLHttpRequest", "WebSocket", "EventSource"]) delete scope[name];
// What a worker of the frame lacks in Chromium, where it is no secure context (D161).
for (const name of ["subtle", "randomUUID"]) Reflect.deleteProperty(Crypto.prototype, name);
// As in a browser: a loader looks for its directory there, and finds none.
Object.defineProperty(globalThis, "location", {
  value: new URL("blob:null/worker"),
  configurable: true,
});
// A browser worker has no `process`: a loader that finds one takes Node's
// file system, not the world's `fetch`, and so is not tested as it runs there.
// Code that must work differently under Node (it cannot import a blob: URL)
// gets Node's modules from `self.playground.node` instead.
const node = process;
const getBuiltinModule = node.getBuiltinModule.bind(node);
// A worker that imports with Node's own loader (`importModuleDynamically`) has Node say that the
// constant is experimental: nothing its reader can act on. Any other warning is said.
const emitWarning = node.emitWarning.bind(node) as (
  warning: string | Error,
  ...rest: unknown[]
) => void;
node.emitWarning = (warning: string | Error, ...rest: unknown[]) => {
  if (!String(warning).startsWith("vm.USE_MAIN_CONTEXT_DEFAULT_LOADER"))
    emitWarning(warning, ...rest);
};
Object.defineProperty(globalThis, "process", { value: undefined, configurable: true });

const target = new EventTarget();
scope.addEventListener = target.addEventListener.bind(target) as WorldScope["addEventListener"];
scope.removeEventListener = target.removeEventListener.bind(
  target,
) as WorldScope["removeEventListener"];
scope["dispatchEvent"] = target.dispatchEvent.bind(target);
scope["postMessage"] = (message: unknown) => port.postMessage({ type: "message", message });
scope["close"] = () => port.postMessage({ type: "closed" });

/** What an error says, and its stack, as the sandbox frame's bootstrap reads them: the package makes what it throws. */
const wordsOf = (error: unknown) => {
  let message = "the worker failed";
  let stack: unknown;
  try {
    message = String(error);
    if (error instanceof Error) stack = error.stack;
  } catch {}
  return { message, ...(typeof stack === "string" ? { stack } : {}) };
};
/** Tells the host that the worker failed: the host cuts what it says (D233). */
const fail = (type: "failed" | "unavailable", error: unknown) =>
  port.postMessage({ type, ...wordsOf(error) });
/** Tells the worker of an error nothing caught; one it does not take ends it. */
const uncaught = (type: string, error: unknown, more: object) => {
  const event = Object.assign(new Event(type, { cancelable: true }), more);
  if (target.dispatchEvent(event)) fail("failed", error);
};
node.on("uncaughtException", (error) =>
  uncaught("error", error, { error, message: wordsOf(error).message }),
);
node.on("unhandledRejection", (error, promise) =>
  uncaught("unhandledrejection", error, { reason: error, promise }),
);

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

const read = async (path: string): Promise<Blob> => {
  const pieces = parts[path];
  const stored = pieces
    ? new Blob(await Promise.all(pieces.map((p) => openAsBlob(join(dir, p)))))
    : await openAsBlob(join(dir, path));
  const encoding = encodings[path];
  // The worker gets the decoded file under its own path, as in a browser.
  return encoding ? decodeBlob(stored, encoding, "") : stored;
};
const blobs = new Map<string, Blob>();
for (const path of files) blobs.set(path, await read(path));
const urlOf = (path: string) => pathToFileURL(join(dir, path)).href;

const started = installWorld(scope, {
  files: blobs,
  ...(lazy.length > 0 ? { lazy: { paths: lazy, get: read } } : {}),
  url: urlOf,
  importScripts: (url) => {
    const path = decodeURIComponent(new URL(url).pathname);
    runInThisContext(readFileSync(path, "utf8"), { filename: path });
  },
  refused: (what) => port.postMessage({ type: "refused", what }),
  node: { getBuiltinModule },
});

port.on("message", (data: unknown) => {
  const event = new Event("message") as Event & { data: unknown };
  Object.defineProperty(event, "data", { value: data });
  target.dispatchEvent(event);
});

try {
  if (module) await import(urlOf(entry));
  else scope.importScripts?.(entry);
  await started();
  port.postMessage({ type: "ready" });
} catch (error) {
  fail("unavailable", error);
}
