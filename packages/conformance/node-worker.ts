/**
 * A package's worker in a Node.js worker thread, in the world the sandbox
 * frame gives it in a browser (../frame/world.ts): `self`, `postMessage`,
 * message events, its own files and nothing else (no `process` either). No network: `fetch`
 * answers only the package's files, and `XMLHttpRequest`, `WebSocket` and
 * `EventSource` are taken away. A request the world refused is reported to
 * the kit, which fails the package on it.
 *
 * workerData: { dir, files: string[], parts: { [file]: its parts' paths },
 * encodings: { [file]: how it is stored }, entry, module }.
 */
import { openAsBlob, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { runInThisContext } from "node:vm";
import { parentPort, workerData } from "node:worker_threads";
import { decodeBlob } from "../data/encoding.ts";
import { installWorld, type WorldScope } from "../frame/world.ts";

const { dir, files, parts, encodings, entry, module } = workerData as {
  dir: string;
  files: string[];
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
// A browser worker has no `process`: a loader that finds one takes Node's
// file system, not the world's `fetch`, and so is not tested as it runs there.
// Code that must work differently under Node (it cannot import a blob: URL)
// gets Node's modules from `self.playground.node` instead.
const getBuiltinModule = process.getBuiltinModule.bind(process);
Object.defineProperty(globalThis, "process", { value: undefined, configurable: true });

const target = new EventTarget();
scope.addEventListener = target.addEventListener.bind(target) as WorldScope["addEventListener"];
scope.removeEventListener = target.removeEventListener.bind(
  target,
) as WorldScope["removeEventListener"];
scope["dispatchEvent"] = target.dispatchEvent.bind(target);
scope["postMessage"] = (message: unknown) => port.postMessage({ type: "message", message });
scope["close"] = () => port.postMessage({ type: "closed" });

const blobs = new Map<string, Blob>();
for (const path of files) {
  const pieces = parts[path];
  const stored = pieces
    ? new Blob(await Promise.all(pieces.map((p) => openAsBlob(join(dir, p)))))
    : await openAsBlob(join(dir, path));
  const encoding = encodings[path];
  // The worker gets the decoded file under its own path, as in a browser.
  blobs.set(path, encoding ? await decodeBlob(stored, encoding, "") : stored);
}
const urlOf = (path: string) => pathToFileURL(join(dir, path)).href;

const started = installWorld(scope, {
  files: blobs,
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
  port.postMessage({
    type: "unavailable",
    message: error instanceof Error ? (error.stack ?? error.message) : String(error),
  });
}
