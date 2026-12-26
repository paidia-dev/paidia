/**
 * A package's worker in a Node.js worker thread: a browser's worker (./node-platform.ts) with the
 * world that the sandbox frame gives it (../frame/world.ts). `fetch` answers only the package's
 * files. A request the world refused is reported to
 * the kit, which fails the package on it. An error or a rejection that nothing catches is an event
 * the worker may take, as in a browser; one it leaves is reported, what it says and its stack apart,
 * and ends the worker.
 */
import { openAsBlob } from "node:fs";
import { join } from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { decodeBlob } from "../data/encoding.ts";
import { installWorld, type WorldScope } from "../frame/world.ts";
import { installPlatform, type Shared, wordsOf } from "./node-platform.ts";

/** What ./node-host.ts gives it. */
export interface PackageWorker extends Shared {
  /** The files that are read when the worker asks. */
  lazy: string[];
  entry: string;
  module: boolean;
}

const { files, isolated, lazy, entry, module } = workerData as PackageWorker;
const port = parentPort;
if (!port) throw new Error("node-worker.ts runs as a worker thread");

/** Tells the host that the worker failed: the host cuts what it says (D233). */
const fail = (type: "failed" | "unavailable", error: unknown) =>
  port.postMessage({ type, ...wordsOf(error) });
const refused = (what: string) => port.postMessage({ type: "refused", what });
const platform = installPlatform({
  files,
  isolated,
  post: (message) => port.postMessage({ type: "message", message }),
  close: () => port.postMessage({ type: "closed" }),
  refused,
  failed: (_, error) => fail("failed", error),
});

const read = async (path: string): Promise<Blob> => {
  const pieces = files.parts[path] ?? [path];
  const blobs = await Promise.all(pieces.map((p) => openAsBlob(join(files.dir, p))));
  const stored = blobs.length === 1 ? (blobs[0] as Blob) : new Blob(blobs);
  const encoding = files.encodings[path];
  // The worker gets the decoded file under its own path, as in a browser.
  return encoding ? decodeBlob(stored, encoding, "") : stored;
};
const blobs = new Map<string, Blob>();
for (const path of files.paths) if (!lazy.includes(path)) blobs.set(path, await read(path));

const scope = globalThis as unknown as WorldScope;
const started = installWorld(scope, {
  files: blobs,
  ...(lazy.length > 0 ? { lazy: { paths: lazy, get: read } } : {}),
  url: platform.urlOf,
  importScripts: platform.importScripts,
  threads: isolated,
  refused,
});

// By `addEventListener`, whose listener gets each message in its turn (`takeTurns`, ./node-platform.ts).
(port as unknown as EventTarget).addEventListener("message", (event) => {
  const { data } = event as MessageEvent;
  platform.tell(new MessageEvent("message", { data }));
});

try {
  if (module) await import(platform.urlOf(entry));
  else scope.importScripts?.(entry);
  await started();
  port.postMessage({ type: "ready" });
} catch (error) {
  fail("unavailable", error);
}
