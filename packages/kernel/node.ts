/**
 * The kernel's Node entry (docs/plan.md D111): what drives workers outside a browser. The
 * conformance kit and `@paidia/core/testing/node` (whose export has only the `node` condition)
 * import it; no other package does, and the element build fails a chunk that holds it.
 *
 * - `Engine`, with a launcher the caller injects (`Launcher`) and, for worker threads, the
 *   requirements judged as they hold there (`NODE_REQUIREMENTS`, D160); the JSON-RPC pieces it
 *   stands on (`Client`, `Router`, a channel's `Listeners`).
 * - `linkOver`: a language-server session on a channel (the page's goes through its
 *   `Connection`).
 * - `readerToken`: a stand-in for the reader's action in tests, refused where `document` exists.
 */
import {
  hostNegotiation,
  type Infer,
  METHOD,
  type Method,
  ROLES,
  workerFeatures,
} from "../protocol/index.ts";
import { mintToken, type ReaderToken } from "./admit.ts";
import type { Channel } from "./channel.ts";
import type { CallOptions, Calls, DocumentSync } from "./connection.ts";
import type { RequirementRows } from "./engine/requirements.ts";
import { rowOf } from "./engine/rows.ts";
import { Peer } from "./peer.ts";
import { Router } from "./router.ts";

/** A server's answer to `initialize`. */
type Initialized = Infer<typeof METHOD.initialize.result>;

export type { ReaderToken } from "./admit.ts";
export { type Channel, Listeners, pair } from "./channel.ts";
export { Engine, type EngineOptions, type EngineState, type RunLimits } from "./engine.ts";
export { asTimeout } from "./engine/rows.ts";
export type { RequirementRows } from "./engine/requirements.ts";
export { Router } from "./router.ts";
export { Client, type Pending, RpcError, Timeout } from "./rpc.ts";
export type { Launched, Launcher } from "./sandbox.ts";

/**
 * How a requirement is judged where the workers are Node.js's worker threads (D160): each holds
 * (`threads`: worker threads share memory). An engine whose launcher starts them takes these as
 * its `requirements`.
 */
export const NODE_REQUIREMENTS: RequirementRows = /* @__PURE__ */ Object.freeze({
  threads: /* @__PURE__ */ Object.freeze({ known: () => undefined }),
});

/** Marks this module: the element build refuses a chunk that holds it. */
export const NODE_ENTRY = "paidia-kernel-node-entry";

/**
 * A language server's session on `channel`, for `LspConnection` under Node: what a page's
 * connection gives it, by the protocol's rows (D133), over a peer and a router of its own, as a
 * page's engine has them: the worker gets the router's integer ids. `close()` rejects what waits
 * and hears nothing more.
 */
export function linkOver(channel: Channel): Pick<Calls, "call" | "on"> & {
  initialize(params: Readonly<Record<string, unknown>>, timeoutMs: number): Promise<Initialized>;
  sync(message: DocumentSync): boolean;
  close(): void;
} {
  let named: { host: readonly string[]; worker: readonly string[] } = { host: [], worker: [] };
  const router = new Router([{ id: "server", serves: [...ROLES], channel }]);
  const peer = new Peer({
    send: (m) => router.post(m),
    negotiated: () => named,
    malformed: () => {},
  });
  router.onMessage = (message, from) => peer.receive(message, from);
  return {
    call: (async (row: Method, params: unknown, options: CallOptions = {}) => {
      const { signal, timeoutMs } = options;
      return peer.call(row, params, { signal, timeoutMs }).result;
    }) as Calls["call"],
    // An owner each: the sessions of several documents serve on one link.
    on: (row, handler) => peer.serve(row, handler, {}),
    initialize: async (params, timeoutMs) => {
      const sent = params as Infer<typeof METHOD.initialize.params>;
      const result = await peer.call(METHOD.initialize, sent, { timeoutMs }).result;
      named = { host: hostNegotiation(sent).features, worker: workerFeatures(result) };
      peer.tell(METHOD.initialized, {});
      return result;
    },
    sync: ({ method, params }) => {
      peer.tell(rowOf(method) as Method, params);
      return true;
    },
    close: () => {
      router.close();
      peer.stop(new Error("the connection closed"));
    },
  };
}

/**
 * A token that stands for the reader's action (`by: token`) in a test under Node; `named`: a
 * press through an element that names the remote's host, a label (`"label"`) or the blocking
 * question's button (`"question"`, D115). Refused where `document`
 * exists: a page's script never gets one, even from a bundled copy.
 */
export function readerToken(options: { named?: "label" | "question" } = {}): ReaderToken {
  if (typeof document !== "undefined")
    throw new TypeError("a reader token is for tests under Node: this realm has a document");
  return mintToken(options.named);
}
