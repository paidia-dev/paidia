/**
 * A channel carries JSON-RPC messages as strings, one per call, both ways:
 * the shape of `@codemirror/lsp-client`'s `Transport`, so that the editor's
 * client, the core's own client and the router plug into one another
 * (docs/plan.md D3, docs/protocol.md §4).
 */
export interface Channel {
  send(message: string): void;
  subscribe(handler: (message: string) => void): void;
  unsubscribe(handler: (message: string) => void): void;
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
