/**
 * The Node side's raw JSON-RPC driver on a channel of strings: requests with timeouts and
 * cancellation, notifications, and the requests a server sends back. It lets the conformance kit
 * drive a server by any method, also one the protocol does not have, and is exported to it as
 * `Client` by `node.ts`. Only `node.ts`, tests and the tests' harness page import it (`biome.json`);
 * a page's connection goes through the kernel's peer (`peer.ts`) and the protocol's table.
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
  request,
  success,
} from "../protocol/index.ts";
import type { Channel } from "./channel.ts";
import { RpcError, Timeout } from "./engine/rows.ts";

export { RpcError, Timeout } from "./engine/rows.ts";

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
  /** Why it closed, once it has. */
  #closed: string | undefined;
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
      if (message.error)
        pending.reject(new RpcError(message.error.code, message.error.message, message.error.data));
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
      if (this.#closed !== undefined) {
        reject(new Error(this.#closed));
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
    if (this.#closed === undefined)
      this.#channel.send(JSON.stringify(notification(method, params)));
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

  /** Rejects every pending request, and each one to come, with the first `reason`; sends nothing more. */
  close(reason = "the connection closed"): void {
    this.#closed ??= reason;
    this.#channel.unsubscribe(this.#receive);
    for (const pending of this.#pending.values()) pending.reject(new Error(reason));
    this.#pending.clear();
  }
}
