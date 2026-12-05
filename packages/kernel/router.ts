/**
 * One connection over a package's several workers (docs/protocol.md §4.3):
 * `initialize`, `shutdown` and document sync go to every worker; other LSP
 * methods to the one serving `lsp`; `playground/*` to the one serving
 * `outputs`. `initialize`'s results are merged, the playground capability
 * taken from the outputs worker. Requests a worker sends the host get ids of
 * the router's own, so two workers' ids never collide. With one worker the
 * router passes everything through.
 */
import {
  ErrorCodes,
  failure,
  type Id,
  isNotification,
  isRequest,
  isResponse,
  type Message,
  parseMessage,
  type ResponseMessage,
} from "../protocol/index.ts";
import { type Channel, Listeners } from "./channel.ts";

export interface RoutedWorker {
  id: string;
  serves: readonly ("lsp" | "outputs")[];
  channel: Channel;
}

const BROADCAST_REQUESTS = new Set(["initialize", "shutdown"]);
const BROADCAST_NOTIFICATIONS = new Set([
  "initialized",
  "exit",
  "textDocument/didOpen",
  "textDocument/didChange",
  "textDocument/didClose",
  "workspace/didChangeConfiguration",
]);

type Collect = {
  id: Id;
  method: string;
  waiting: number;
  responses: Map<string, ResponseMessage>;
};

export class Router implements Channel {
  readonly #workers: RoutedWorker[];
  readonly #listeners = new Listeners();
  /** Where each of the host's requests went, for `$/cancelRequest`. */
  readonly #routed = new Map<Id, RoutedWorker>();
  readonly #collecting = new Map<Id, Collect>();
  /** The router's ids for the workers' requests to the host. */
  readonly #fromWorkers = new Map<string, { worker: RoutedWorker; id: Id }>();
  #nextServerId = 1;
  readonly #handlers: ((m: string) => void)[] = [];
  /** Malformed messages, for the host to report. */
  onMalformed: (worker: string, reason: string) => void = () => {};

  constructor(workers: RoutedWorker[]) {
    this.#workers = workers;
    for (const worker of workers) {
      const handler = (text: string) => this.#fromWorker(worker, text);
      this.#handlers.push(handler);
      worker.channel.subscribe(handler);
    }
  }

  subscribe = (handler: (message: string) => void): void => this.#listeners.add(handler);
  unsubscribe = (handler: (message: string) => void): void => this.#listeners.delete(handler);

  #serving(what: "lsp" | "outputs"): RoutedWorker | undefined {
    return this.#workers.find((w) => w.serves.includes(what)) ?? this.#workers[0];
  }

  #target(method: string): RoutedWorker | undefined {
    return method.startsWith("playground/") ? this.#serving("outputs") : this.#serving("lsp");
  }

  #emit(message: Message): void {
    this.#listeners.emit(JSON.stringify(message));
  }

  send(text: string): void {
    const message = parseMessage(text);
    if (message instanceof Error) return;
    if (isRequest(message)) {
      if (BROADCAST_REQUESTS.has(message.method) && this.#workers.length > 1) {
        this.#collecting.set(message.id, {
          id: message.id,
          method: message.method,
          waiting: this.#workers.length,
          responses: new Map(),
        });
        for (const worker of this.#workers) worker.channel.send(text);
        return;
      }
      const worker = this.#target(message.method);
      if (!worker) {
        this.#emit(failure(message.id, ErrorCodes.MethodNotFound, "no worker"));
        return;
      }
      this.#routed.set(message.id, worker);
      worker.channel.send(text);
    } else if (isNotification(message)) {
      if (BROADCAST_NOTIFICATIONS.has(message.method)) {
        for (const worker of this.#workers) worker.channel.send(text);
      } else if (message.method === "$/cancelRequest") {
        const id = (message.params as { id?: Id } | undefined)?.id;
        const worker = id === undefined ? undefined : this.#routed.get(id);
        if (worker) worker.channel.send(text);
        else if (id !== undefined && this.#collecting.has(id))
          for (const w of this.#workers) w.channel.send(text);
      } else this.#target(message.method)?.channel.send(text);
    } else if (isResponse(message) && message.id !== null) {
      // The host answers a worker's request: back to that worker, its own id restored.
      const key = String(message.id);
      const origin = this.#fromWorkers.get(key);
      if (!origin) return;
      this.#fromWorkers.delete(key);
      origin.worker.channel.send(JSON.stringify({ ...message, id: origin.id }));
    }
  }

  #fromWorker(worker: RoutedWorker, text: string): void {
    const message = parseMessage(text);
    if (message instanceof Error) {
      this.onMalformed(worker.id, message.message);
      return;
    }
    if (isResponse(message)) {
      if (message.id === null) return;
      const collect = this.#collecting.get(message.id);
      if (collect) {
        // One answer per worker: a repeat must not stand in for another worker's.
        if (collect.responses.has(worker.id)) return;
        collect.responses.set(worker.id, message);
        if (--collect.waiting === 0) {
          this.#collecting.delete(message.id);
          this.#emit(this.#merge(collect));
        }
        return;
      }
      // Only the worker the request went to may answer it.
      if (this.#routed.get(message.id) !== worker) return;
      this.#routed.delete(message.id);
      this.#emit(message);
    } else if (isRequest(message)) {
      if (this.#workers.length === 1) {
        this.#listeners.emit(text);
        return;
      }
      const id = `router:${this.#nextServerId++}`;
      this.#fromWorkers.set(id, { worker, id: message.id });
      this.#emit({ ...message, id });
    } else {
      this.#listeners.emit(text);
    }
  }

  /** One answer from all: the first error, or the results merged. */
  #merge(collect: Collect): ResponseMessage {
    const responses = this.#workers.flatMap((w) => {
      const r = collect.responses.get(w.id);
      return r ? [{ worker: w, response: r }] : [];
    });
    const failed = responses.find((r) => r.response.error);
    if (failed) return { ...failed.response, id: collect.id };
    if (collect.method !== "initialize") return { jsonrpc: "2.0", id: collect.id, result: null };
    const lsp = this.#serving("lsp");
    const outputs = this.#serving("outputs");
    const resultOf = (w: RoutedWorker | undefined) =>
      (responses.find((r) => r.worker === w)?.response.result ?? {}) as {
        capabilities?: { experimental?: Record<string, unknown> } & Record<string, unknown>;
        serverInfo?: unknown;
      };
    const base = resultOf(lsp);
    const playground = resultOf(outputs).capabilities?.experimental?.["playground"];
    const capabilities = { ...base.capabilities };
    const experimental = { ...capabilities.experimental };
    if (playground === undefined) delete experimental["playground"];
    else experimental["playground"] = playground;
    capabilities.experimental = experimental;
    return { jsonrpc: "2.0", id: collect.id, result: { ...base, capabilities } };
  }

  /** Stops listening to the workers. */
  close(): void {
    this.#workers.forEach((worker, i) => {
      const handler = this.#handlers[i];
      if (handler) worker.channel.unsubscribe(handler);
    });
  }
}
