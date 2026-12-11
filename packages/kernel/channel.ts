import { ErrorCodes, failure, type Message } from "../protocol/index.ts";

/**
 * A channel carries JSON-RPC messages as strings, one per call, both ways,
 * so that the session, the core's own client and the router plug into one another
 * (docs/plan.md D3, docs/protocol.md §4).
 */
export interface Channel {
  send(message: string): void;
  subscribe(handler: (message: string) => void): void;
  unsubscribe(handler: (message: string) => void): void;
}

/**
 * A message as text. One nested deeper than the runtime can write keeps its place without what it
 * carried: a request or a notification has no parameters, and an answer is an error.
 */
export function textOf(message: Message): string {
  try {
    return JSON.stringify(message);
  } catch {
    return JSON.stringify(
      "method" in message
        ? { ...message, params: undefined }
        : failure(message.id, ErrorCodes.InternalError, "the answer is nested too deep"),
    );
  }
}

/** Two channels joined back to back, for tests and for in-page servers. */
export function pair(): [Channel, Channel] {
  const a = new Set<(m: string) => void>();
  const b = new Set<(m: string) => void>();
  const deliver = (to: Set<(m: string) => void>, message: string) =>
    queueMicrotask(() => {
      for (const handler of [...to]) handler(message);
    });
  return [
    {
      send: (m) => deliver(b, m),
      subscribe: (h) => a.add(h),
      unsubscribe: (h) => a.delete(h),
    },
    {
      send: (m) => deliver(a, m),
      subscribe: (h) => b.add(h),
      unsubscribe: (h) => b.delete(h),
    },
  ];
}

/** A set of handlers, the subscribe side of a channel. */
export class Listeners {
  #handlers = new Set<(message: string) => void>();
  get size(): number {
    return this.#handlers.size;
  }
  add = (handler: (message: string) => void): void => {
    this.#handlers.add(handler);
  };
  delete = (handler: (message: string) => void): void => {
    this.#handlers.delete(handler);
  };
  /** Calls every handler; one that throws is reported, and the others still get the message. */
  emit(message: string): void {
    for (const handler of [...this.#handlers]) {
      try {
        handler(message);
      } catch (error) {
        console.error(error);
      }
    }
  }
}
