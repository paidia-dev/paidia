/**
 * Starts a package's worker in a Node.js worker thread (./node-worker.ts)
 * and gives its messages as a Channel, as the sandbox frame gives them to
 * the page in a browser. `nodeLauncher` does it for an engine, in place of the frame.
 */
import { Worker } from "node:worker_threads";
// Types only: the hosted world (packages.remote-world) loads none of the kernel.
import type { Channel, Launched, Launcher } from "../kernel/node.ts";
import { printable } from "../data/printable.ts";
import { workerError } from "../frame/failure.ts";
import type { Manifest, Variant } from "../protocol/index.ts";
import { beside, LIMITS } from "./node-platform.ts";
import type { PackageWorker } from "./node-worker.ts";
import { unpacked } from "./stored.ts";

export interface NodeWorker {
  channel: Channel;
  /** Resolves once the entry has run; rejects if it threw (the variant is unavailable), with the worker's error (`workerError`). */
  ready: Promise<void>;
  /**
   * Resolves when the worker ended: it called `close()`, or its thread exited. With its error, if it failed
   * (`workerError`), or with how its remote closed it.
   */
  exited: Promise<Error | undefined>;
  /** What the worker tried to reach outside its files. */
  refused: string[];
  /** Strings that were not posted as strings (dropped, as the frame drops them). */
  dropped: number;
  terminate(): Promise<void>;
}

export function startNodeWorker(dir: string, variant: Variant): NodeWorker {
  const paths = variant.files.map((f) => f.path);
  const data: PackageWorker = {
    files: {
      dir,
      paths,
      // A file stored in parts is joined from them, and an encoded one decoded, as the engine does.
      parts: Object.fromEntries(
        variant.files.flatMap((f) => (f.parts ? [[f.path, f.parts.map((p) => p.path)]] : [])),
      ),
      encodings: Object.fromEntries(
        variant.files.flatMap(({ path, encoding, decoded = 0 }) =>
          encoding ? [[path, { encoding, decoded }]] : [],
        ),
      ),
    },
    // Only a variant that asks for threads gets an isolated frame (D160).
    isolated: variant.requires?.includes("threads") ?? false,
    // Read when the worker asks, as a page fetches them (D189).
    lazy: variant.files.filter((f) => f.lazy).map((f) => f.path),
    entry: variant.entry,
    module: variant.module ?? false,
  };
  const worker = new Worker(beside("node-worker"), {
    workerData: data,
    // The environment of whoever starts it may hold keys. The workers it starts inherit this one (D243).
    env: {},
    resourceLimits: LIMITS,
    stdout: true,
    stderr: true,
  });
  // What it prints on its console, or a worker it starts does, goes to stderr: on a remote, stdout
  // is the messages to the page (./world-host.ts). It is a stranger's text for a terminal (D243).
  for (const printed of [worker.stdout, worker.stderr])
    printed.setEncoding("utf8").on("data", (text: string) => process.stderr.write(printable(text)));
  const handlers = new Set<(message: string) => void>();
  // Every handler gets the message; one that throws is reported, and the others still get it.
  const emit = (message: string) => {
    for (const handler of [...handlers]) {
      try {
        handler(message);
      } catch (error) {
        console.error(error);
      }
    }
  };
  const refused: string[] = [];
  const state = { dropped: 0 };
  let ended: (why?: Error) => void = () => {};
  const exited = new Promise<Error | undefined>((resolve) => {
    ended = resolve;
  });
  const ready = new Promise<void>((resolve, reject) => {
    worker.on(
      "message",
      (data: { type: string; message?: unknown; stack?: string; what?: string }) => {
        switch (data.type) {
          case "message":
            if (typeof data.message === "string") emit(data.message);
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
            reject(workerError(String(data.message), data.stack));
            break;
          case "failed": {
            // As a host does: a worker that failed is ended.
            const why = workerError(String(data.message), data.stack);
            ended(why);
            reject(why);
            void worker.terminate();
            break;
          }
        }
      },
    );
    // Node.js ended the thread, at its memory limit for example.
    worker.on("error", (error) => {
      const why = workerError(error instanceof Error ? error.message : String(error));
      ended(why);
      reject(why);
    });
    worker.on("exit", (code) => {
      ended();
      reject(workerError(`the worker exited (${code})`));
    });
  });
  ready.catch(() => {});
  return {
    channel: {
      send: (message) => worker.postMessage(message),
      subscribe: (handler) => handlers.add(handler),
      unsubscribe: (handler) => handlers.delete(handler),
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

/** A launcher whose workers run in worker threads, and the end of every worker it stopped. */
export interface NodeLauncher extends Launcher {
  /** Resolves once every worker this launcher stopped has ended. */
  stopped(): Promise<void>;
}

/**
 * The engine's launcher under Node.js (in place of the sandbox frame): each worker is the variant
 * of `manifest` with the entry and the files the engine asks for, started from the package in
 * `dir` (`startNodeWorker`). A worker that ends by itself is a failure the engine hears of.
 */
export function nodeLauncher(dir: string, manifest: Manifest): NodeLauncher {
  const ending = new Set<Promise<void>>();
  return {
    start(id, entry, _module, files, { lazy } = {}): Launched {
      const paths = [...Object.keys(files), ...(lazy?.paths ?? [])];
      const variant = manifest.workers
        .flatMap((w) => w.variants)
        .find(
          (v) =>
            v.entry === entry &&
            v.files.length === paths.length &&
            v.files.every((f) => paths.includes(f.path)),
        );
      if (variant === undefined) throw new Error(`no variant of ${id} has the entry ${entry}`);
      const worker = startNodeWorker(dir, variant);
      let stopped = false;
      return {
        channel: worker.channel,
        ready: worker.ready,
        onFailed: (handler) =>
          void worker.exited.then((why = workerError("the worker ended")) => {
            if (!stopped) handler(why.message, why);
          }),
        refused: worker.refused,
        stop: () => {
          stopped = true;
          const end = worker.terminate().catch(() => {});
          ending.add(end);
          void end.finally(() => ending.delete(end));
        },
      };
    },
    unpack: (file, decoded, mime) => unpacked(file, { encoding: "brotli", decoded }, mime),
    close: () => {},
    stopped: async () => {
      await Promise.all(ending);
    },
  };
}
