/**
 * One connection over a package's several workers (docs/protocol.md §4.3):
 * `initialize`, `shutdown` and document sync go to every worker; other LSP
 * methods to the one serving `lsp`; `playground/*` to the one serving
 * `outputs`. `initialize`'s results are merged, the playground capability
 * taken from the outputs worker. Requests a worker sends the host get ids of
 * the router's own, so two workers' ids never collide. With one worker the
 * router passes everything through.
 *
 * A package's workers start by role (D113), so a worker can join after the page initialized
 * the others (`add`, `join`): it is initialized with the page's own `initialize` and receives no
 * broadcast before; and a later `initialize` from a client is answered per worker, from what
 * each answered, so no worker is initialized twice.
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
  /** Workers added after construction and not yet initialized: they receive nothing broadcast. */
  readonly #pending = new Set<RoutedWorker>();
  /** Whether a worker was added: from then on `initialize` and `initialized` are per worker. */
  #grew = false;
  /** What each worker answered to `initialize`. */
  readonly #initResults = new Map<string, ResponseMessage>();
  /** The workers that were sent `initialized`. */
  readonly #notified = new Set<string>();
  #initializedSeen = false;
  /** The ids of `initialize` requests sent to one worker, whose answer is kept like the broadcast's. */
  readonly #initRequests = new Set<Id>();
  /** The router's own requests to one worker (a joining worker's `initialize`). */
  readonly #direct = new Map<Id, { worker: RoutedWorker; resolve: (r: ResponseMessage) => void }>();
  #nextDirect = 1;
  readonly #listeners = new Listeners();
  /** Where each of the host's requests went, for `$/cancelRequest`. */
  readonly #routed = new Map<Id, RoutedWorker>();
  readonly #collecting = new Map<Id, Collect>();
  /** The router's ids for the workers' requests to the host. */
  readonly #fromWorkers = new Map<string, { worker: RoutedWorker; id: Id }>();
  #nextServerId = 1;
  readonly #handlers = new Map<RoutedWorker, (m: string) => void>();
  /** Malformed messages, for the host to report. */
  onMalformed: (worker: string, reason: string) => void = () => {};

  constructor(workers: RoutedWorker[]) {
    this.#workers = [...workers];
    for (const worker of workers) this.#listen(worker);
  }

  #listen(worker: RoutedWorker): void {
    const handler = (text: string) => this.#fromWorker(worker, text);
    this.#handlers.set(worker, handler);
    worker.channel.subscribe(handler);
  }

  /** `initialize` requests that came while a worker joined: sent once it has, so they see it. */
  #held: string[] = [];

  /** Sends what was held while a worker joined, once none is left joining. */
  #release(): void {
    if (this.#pending.size > 0) return;
    for (const text of this.#held.splice(0)) this.send(text);
  }

  /** The workers broadcasts reach: all but those still joining. */
  #live(): RoutedWorker[] {
    return this.#workers.filter((w) => !this.#pending.has(w));
  }

  /**
   * Adds a worker whose role started after the page began (D113). It is `pending`, and gets
   * nothing broadcast, until `join` has initialized it.
   */
  add(worker: RoutedWorker): void {
    this.#grew = true;
    this.#pending.add(worker);
    this.#workers.push(worker);
    this.#listen(worker);
  }

  /**
   * Initializes an added worker as the page did the others: `initialize` with `params` (what the
   * page sent; none if it has not yet, and then the page's own comes through the router), then
   * `initialized` if the page sent it. After this broadcasts reach it.
   */
  async join(worker: RoutedWorker, params: unknown, timeoutMs: number): Promise<void> {
    if (params !== undefined) {
      const id = `router:init:${this.#nextDirect++}`;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const answer = await new Promise<ResponseMessage>((resolve, reject) => {
        timer = setTimeout(() => {
          this.#direct.delete(id);
          reject(
            new Error(`the worker ${worker.id} did not answer initialize within ${timeoutMs} ms`),
          );
        }, timeoutMs);
        this.#direct.set(id, { worker, resolve });
        worker.channel.send(JSON.stringify({ jsonrpc: "2.0", id, method: "initialize", params }));
      }).finally(() => clearTimeout(timer));
      if (answer.error)
        throw new Error(`the worker ${worker.id} refused initialize: ${answer.error.message}`);
      this.#initResults.set(worker.id, answer);
      if (this.#initializedSeen) {
        this.#notified.add(worker.id);
        worker.channel.send(JSON.stringify({ jsonrpc: "2.0", method: "initialized", params: {} }));
      }
    }
    this.#pending.delete(worker);
    this.#release();
  }

  /** Sends `text` to one worker only (the engine's replay of documents to a joined worker). */
  sendTo(worker: RoutedWorker, text: string): void {
    worker.channel.send(text);
  }

  /** Forgets a worker that failed to join. */
  drop(worker: RoutedWorker): void {
    const handler = this.#handlers.get(worker);
    if (handler) worker.channel.unsubscribe(handler);
    this.#handlers.delete(worker);
    this.#pending.delete(worker);
    const at = this.#workers.indexOf(worker);
    if (at >= 0) this.#workers.splice(at, 1);
    this.#release();
  }

  subscribe = (handler: (message: string) => void): void => this.#listeners.add(handler);
  unsubscribe = (handler: (message: string) => void): void => this.#listeners.delete(handler);

  #serving(what: "lsp" | "outputs"): RoutedWorker | undefined {
    const live = this.#live();
    return live.find((w) => w.serves.includes(what)) ?? live[0];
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
      // A client that initializes while a worker joins is answered with that worker in it.
      if (message.method === "initialize" && this.#pending.size > 0) {
        this.#held.push(text);
        return;
      }
      const live = this.#live();
      if (BROADCAST_REQUESTS.has(message.method) && live.length > 1) {
        // A worker that already answered `initialize` is not asked again: its answer stands.
        const cached = new Map<string, ResponseMessage>();
        const asked: RoutedWorker[] = [];
        for (const worker of live) {
          const known =
            message.method === "initialize" && this.#grew
              ? this.#initResults.get(worker.id)
              : undefined;
          if (known) cached.set(worker.id, known);
          else asked.push(worker);
        }
        const collect: Collect = {
          id: message.id,
          method: message.method,
          waiting: asked.length,
          responses: cached,
        };
        if (asked.length === 0) {
          this.#emit(this.#merge(collect));
          return;
        }
        this.#collecting.set(message.id, collect);
        for (const worker of asked) worker.channel.send(text);
        return;
      }
      const worker = this.#target(message.method);
      if (!worker) {
        this.#emit(failure(message.id, ErrorCodes.MethodNotFound, "no worker"));
        return;
      }
      this.#routed.set(message.id, worker);
      if (message.method === "initialize") this.#initRequests.add(message.id);
      worker.channel.send(text);
    } else if (isNotification(message)) {
      if (BROADCAST_NOTIFICATIONS.has(message.method)) {
        if (message.method === "initialized") this.#initializedSeen = true;
        for (const worker of this.#live()) {
          // Once workers join late, each is told `initialized` once.
          if (message.method === "initialized" && this.#grew) {
            if (this.#notified.has(worker.id)) continue;
            this.#notified.add(worker.id);
          }
          worker.channel.send(text);
        }
      } else if (message.method === "$/cancelRequest") {
        const id = (message.params as { id?: Id } | undefined)?.id;
        const worker = id === undefined ? undefined : this.#routed.get(id);
        if (worker) worker.channel.send(text);
        else if (id !== undefined && this.#collecting.has(id))
          for (const w of this.#live()) w.channel.send(text);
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
      const direct = this.#direct.get(message.id);
      if (direct) {
        if (direct.worker !== worker) return;
        this.#direct.delete(message.id);
        direct.resolve(message);
        return;
      }
      const collect = this.#collecting.get(message.id);
      if (collect) {
        // One answer per worker: a repeat must not stand in for another worker's.
        if (collect.responses.has(worker.id)) return;
        collect.responses.set(worker.id, message);
        if (collect.method === "initialize" && !message.error)
          this.#initResults.set(worker.id, message);
        if (--collect.waiting === 0) {
          this.#collecting.delete(message.id);
          this.#emit(this.#merge(collect));
        }
        return;
      }
      // Only the worker the request went to may answer it.
      if (this.#routed.get(message.id) !== worker) return;
      this.#routed.delete(message.id);
      if (this.#initRequests.delete(message.id) && !message.error)
        this.#initResults.set(worker.id, message);
      this.#emit(message);
    } else if (isRequest(message)) {
      if (this.#workers.length === 1 && !this.#grew) {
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
    for (const [worker, handler] of this.#handlers) worker.channel.unsubscribe(handler);
    this.#handlers.clear();
  }
}
