/**
 * The kernel's Node entry (docs/plan.md D111): what drives workers outside a browser. The
 * conformance kit and `paidia/testing` (under the `node` export condition) import it; no
 * other package does, and the element build fails a chunk that holds it.
 *
 * - `Engine`, with a launcher the caller injects (`Launcher`), and the JSON-RPC pieces it
 *   stands on (`Client`, `Router`, a channel's `Listeners`).
 * - `initializeOver`: a language-server session's start on a channel (the page's goes
 *   through `Connection.lsp`).
 * - `readerToken`: a stand-in for the reader's action in tests, refused where `document` exists.
 */
import { mintToken, type ReaderToken } from "./admit.ts";
import type { Channel } from "./channel.ts";
import { Client } from "./rpc.ts";

export type { ReaderToken } from "./admit.ts";
export { type Channel, Listeners, pair } from "./channel.ts";
export { Engine, type EngineOptions, type EngineState, type RunLimits } from "./engine.ts";
export { Router } from "./router.ts";
export { Client, type Pending, RpcError, Timeout } from "./rpc.ts";
export type { Launched, Launcher } from "./sandbox.ts";

/** Marks this module: the element build refuses a chunk that holds it. */
export const NODE_ENTRY = "paidia-kernel-node-entry";

/**
 * A language-server session's `initialize` on `channel`, for `LspConnection.start` under
 * Node: sends it, then `initialized`, and gives the answer and the client as the link.
 */
export function initializeOver(
  channel: Channel,
): (
  params: Record<string, unknown>,
  timeoutMs: number,
) => Promise<{ result: unknown; link: Client }> {
  return async (params, timeoutMs) => {
    const client = new Client(channel);
    try {
      const result = await client.request("initialize", params, { timeoutMs }).result;
      client.notify("initialized", {});
      return { result, link: client };
    } catch (error) {
      client.close();
      throw error;
    }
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
