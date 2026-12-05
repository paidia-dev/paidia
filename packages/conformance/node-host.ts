/**
 * Starts a package's worker in a Node.js worker thread (./node-worker.ts)
 * and gives its messages as a Channel, as the sandbox frame gives them to
 * the page in a browser.
 */
import { Worker } from "node:worker_threads";
import { Listeners, type Channel } from "../kernel/channel.ts";
import type { Variant } from "../protocol/index.ts";

export interface NodeWorker {
  channel: Channel;
  /** Resolves once the entry has run; rejects if it threw (the variant is unavailable). */
  ready: Promise<void>;
  /** Resolves when the worker ended: it called `close()`, or its thread exited. */
  exited: Promise<void>;
  /** What the worker tried to reach outside its files. */
  refused: string[];
  /** Strings that were not posted as strings (dropped, as the frame drops them). */
  dropped: number;
  terminate(): Promise<void>;
}

export function startNodeWorker(dir: string, variant: Variant): NodeWorker {
  // Beside this module, compiled (`.js`, the npm package) or not (`.ts`).
  const extension = import.meta.url.endsWith(".js") ? ".js" : ".ts";
  const worker = new Worker(new URL(`./node-worker${extension}`, import.meta.url), {
    workerData: {
      dir,
      files: variant.files.map((f) => f.path),
      // A file stored in parts is joined from them, and an encoded one decoded, as the engine does.
      parts: Object.fromEntries(
        variant.files.flatMap((f) => (f.parts ? [[f.path, f.parts.map((p) => p.path)]] : [])),
      ),
      encodings: Object.fromEntries(
        variant.files.flatMap((f) => (f.encoding ? [[f.path, f.encoding]] : [])),
      ),
      entry: variant.entry,
      module: variant.module ?? false,
    },
    // A stack like a browser worker's, not Node's larger default.
    resourceLimits: { stackSizeMb: 4 },
  });
  const listeners = new Listeners();
  const refused: string[] = [];
  const state = { dropped: 0 };
  let ended: () => void = () => {};
  const exited = new Promise<void>((resolve) => {
    ended = resolve;
  });
  const ready = new Promise<void>((resolve, reject) => {
    worker.on("message", (data: { type: string; message?: unknown; what?: string }) => {
      switch (data.type) {
        case "message":
          if (typeof data.message === "string") listeners.emit(data.message);
          else state.dropped++;
          break;
        case "refused":
          refused.push(String(data.what));
          break;
        case "ready":
          resolve();
          break;
        case "closed":
          ended();
          break;
        case "unavailable":
          reject(new Error(String(data.message)));
          break;
      }
    });
    worker.on("error", reject);
    worker.on("exit", (code) => {
      ended();
      reject(new Error(`the worker exited (${code})`));
    });
  });
  ready.catch(() => {});
  return {
    channel: {
      send: (message) => worker.postMessage(message),
      subscribe: listeners.add,
      unsubscribe: listeners.delete,
    },
    ready,
    exited,
    refused,
    get dropped() {
      return state.dropped;
    },
    terminate: async () => {
      await worker.terminate();
    },
  };
}
