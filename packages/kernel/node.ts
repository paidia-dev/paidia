/**
 * The kernel's Node entry (docs/plan.md D111): what drives workers outside a browser. The
 * conformance kit and `paidia/testing` (under the `node` export condition) import it; no
 * other package does, and the element build fails a chunk that holds it.
 *
 * - `Engine`, with a launcher the caller injects (`Launcher`), and the JSON-RPC pieces it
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
  parseMessage,
  ROLES,
  workerFeatures,
} from "../protocol/index.ts";
import { mintToken, type ReaderToken } from "./admit.ts";
import { type Channel, textOf } from "./channel.ts";
import type { CallOptions, Calls, DocumentSync } from "./connection.ts";
import { Peer, rowOf } from "./peer.ts";

/** A server's answer to `initialize`. */
type Initialized = Infer<typeof METHOD.initialize.result>;

export type { ReaderToken } from "./admit.ts";
export { type Channel, Listeners, pair } from "./channel.ts";
export { Engine, type EngineOptions, type EngineState, type RunLimits } from "./engine.ts";
export { Router } from "./router.ts";
export { Client, type Pending, RpcError, Timeout } from "./rpc.ts";
export type { Launched, Launcher } from "./sandbox.ts";

/** Marks this module: the element build refuses a chunk that holds it. */
export const NODE_ENTRY = "paidia-kernel-node-entry";

/**
 * A language server's session on `channel`, for `LspConnection` under Node: what a page's
 * connection gives it, by the protocol's rows (D133), over a peer of its own. `close()` rejects
 * what waits and hears nothing more.
 */
export function linkOver(channel: Channel): Pick<Calls, "call" | "on"> & {
  initialize(params: Readonly<Record<string, unknown>>, timeoutMs: number): Promise<Initialized>;
  sync(message: DocumentSync): void;
  close(): void;
} {
  let named: { host: readonly string[]; worker: readonly string[] } = { host: [], worker: [] };
  const speaker = { serves: ROLES, initialized: false };
  const peer = new Peer({
    send: (m) => channel.send(textOf(m)),
    negotiated: () => named,
    malformed: () => {},
  });
  const hear = (text: string) => {
    const message = parseMessage(text);
    if (!(message instanceof Error)) peer.receive(message, speaker);
  };
  channel.subscribe(hear);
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
      speaker.initialized = true;
      peer.tell(METHOD.initialized, {});
      return result;
    },
    sync: ({ method, params }) => peer.tell(rowOf(method) as Method, params),
    close: () => {
      channel.unsubscribe(hear);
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
