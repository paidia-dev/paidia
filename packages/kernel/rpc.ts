/**
 * The core's JSON-RPC client: requests with timeouts and cancellation,
 * notifications, and the requests a server sends back. The editor talks LSP
 * through the language-server session (D85) on the same connection; this client runs
 * outputs (`playground/*`) and lets the conformance kit drive a server.
 *
 * Every message from a server is parsed and checked as JSON-RPC 2.0 before
 * anything reads it (`parseMessage`): a package's worker can say anything.
 */
import {
  ErrorCodes,
  failure,
  type Id,
  isNotification,
  isRequest,
  isResponse,
  notification,
  parseMessage,
  type ResponseError,
  request,
  success,
} from "../protocol/index.ts";
import type { Channel } from "./channel.ts";

export class RpcError extends Error {
  readonly code: number;
  readonly data: unknown;
  constructor(error: ResponseError) {
    super(error.message);
    this.code = error.code;
    this.data = error.data;
  }
}

/** The request outlived its timeout; the caller decides what to restart. */
export class Timeout extends Error {
  readonly step: string | undefined;
  readonly ms: number | undefined;

  constructor(message?: string, step?: string, ms?: number) {
    super(message);
    this.name = "Timeout";
    this.step = step;
    this.ms = ms;
  }
}

export interface Pending<T> {
  id: Id;
  result: Promise<T>;
  /** Sends `$/cancelRequest`; the server still answers, with RequestCancelled. */
  cancel(): void;
}

type NotificationHandler = (params: unknown) => void;
type RequestHandler = (params: unknown) => unknown;

export class Client {
  readonly #channel: Channel;
  readonly #pending = new Map<Id, { resolve(v: unknown): void; reject(e: Error): void }>();
  readonly #notifications = new Map<string, Set<NotificationHandler>>();
  readonly #requests = new Map<string, RequestHandler>();
  #next = 1;
  readonly #prefix: string;
  readonly #answers: boolean;
  #closed = false;
  /** Malformed messages from the server, for the host to report. */
  onMalformed: (reason: string) => void = () => {};

  /**
   * `idPrefix` makes this client's ids strings of its own (`pg-1`), so that
   * it can share a connection with the editor's client, whose ids are
   * numbers. `answersRequests: false` leaves the server's requests to that
   * other client, so that each is answered once.
   */
  constructor(channel: Channel, options: { idPrefix?: string; answersRequests?: boolean } = {}) {
    this.#channel = channel;
    this.#prefix = options.idPrefix ?? "";
    this.#answers = options.answersRequests ?? true;
    channel.subscribe(this.#receive);
  }

  #receive = (text: string): void => {
    const message = parseMessage(text);
    if (message instanceof Error) {
      this.onMalformed(message.message);
      return;
    }
    if (isResponse(message)) {
      const pending = message.id === null ? undefined : this.#pending.get(message.id);
      if (!pending) return;
      this.#pending.delete(message.id as Id);
      if (message.error) pending.reject(new RpcError(message.error));
      else pending.resolve(message.result);
    } else if (isRequest(message)) {
      if (!this.#answers) return;
      const handler = this.#requests.get(message.method);
      if (!handler) {
        this.#channel.send(
          JSON.stringify(failure(message.id, ErrorCodes.MethodNotFound, message.method)),
        );
        return;
      }
      Promise.resolve()
        .then(() => handler(message.params))
        .then(
          (result) => this.#channel.send(JSON.stringify(success(message.id, result))),
          (error: unknown) =>
            this.#channel.send(
              JSON.stringify(failure(message.id, ErrorCodes.InternalError, String(error))),
            ),
        );
    } else if (isNotification(message)) {
      for (const handler of this.#notifications.get(message.method) ?? []) handler(message.params);
    }
  };

  /**
   * Sends a request. With `timeoutMs`, the result rejects with `Timeout`
   * once it is up (after cancelling the request); the caller may then
   * restart the server.
   */
  request<T = unknown>(
    method: string,
    params?: unknown,
    options: { timeoutMs?: number } = {},
  ): Pending<T> {
    const n = this.#next++;
    const id: Id = this.#prefix ? `${this.#prefix}${n}` : n;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const result = new Promise<T>((resolve, reject) => {
      if (this.#closed) {
        reject(new Error("the connection is closed"));
        return;
      }
      this.#pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v as T);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      if (options.timeoutMs !== undefined) {
        timer = setTimeout(() => {
          this.#notify("$/cancelRequest", { id });
          this.#pending.delete(id);
          reject(new Timeout(`${method} took longer than ${options.timeoutMs} ms`));
        }, options.timeoutMs);
      }
      this.#channel.send(JSON.stringify(request(id, method, params)));
    });
    return { id, result, cancel: () => this.#notify("$/cancelRequest", { id }) };
  }

  notify(method: string, params?: unknown): void {
    this.#notify(method, params);
  }

  #notify(method: string, params?: unknown): void {
    if (!this.#closed) this.#channel.send(JSON.stringify(notification(method, params)));
  }

  onNotification(method: string, handler: NotificationHandler): () => void {
    let set = this.#notifications.get(method);
    if (!set) {
      set = new Set();
      this.#notifications.set(method, set);
    }
    set.add(handler);
    return () => set.delete(handler);
  }

  /** Answers the server's requests of `method` (by default: MethodNotFound). */
  onRequest(method: string, handler: RequestHandler): void {
    this.#requests.set(method, handler);
  }

  /** Rejects every pending request, and sends nothing more. */
  close(reason = "the connection closed"): void {
    this.#closed = true;
    this.#channel.unsubscribe(this.#receive);
    for (const pending of this.#pending.values()) pending.reject(new Error(reason));
    this.#pending.clear();
  }
}
