// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What a run may bring to a worker, held to the package's manifest before the worker sees it: `stdin`,
 * `argv`, `options` and `session` only where the output declares them (docs/protocol.md §5.2). A page's
 * kernel does the same before it sends, and a worker need not know its manifest; but whoever can open
 * a connection to a remote may send anything, so for the workers of a remote it is done here.
 */
import {
  checkRunInputs,
  encodeFrame,
  ErrorCodes,
  failure,
  isRequest,
  type Manifest,
  METHOD,
  parseMessage,
} from "../protocol/index.ts";

/** The longest text of an answer: a fault names what the client sent, and that may be a megabyte. */
const FAULT_CHARS = 200;

/** What is wrong with a run as the manifest has it; undefined for one that is right. */
function runFault(manifest: Manifest, params: unknown): string | undefined {
  if (typeof params !== "object" || params === null) return "a run has parameters";
  const id = Object.hasOwn(params, "output") ? (params as { output?: unknown }).output : undefined;
  if (typeof id !== "string") return "output is not a string";
  const output = manifest.outputs.find((each) => each.id === id);
  return output ? checkRunInputs(output, params) : `no output ${id}`;
}

/**
 * A frame of the page as its worker gets it, framed for its stdin (`pass`), or the answer that a run
 * gets which the manifest does not allow (`answer`; none for a notification, which has none).
 * Undefined for a frame that is no JSON-RPC message. The worker reads the message as it was read
 * here and not the page's text, in which a key may stand twice. An answer is short whatever was
 * sent: its text is cut, and a request's id is at most 256 characters.
 */
export function readFrame(
  manifest: Manifest,
  text: string,
): { pass: Uint8Array } | { answer: string | undefined } | undefined {
  const message = parseMessage(text);
  if (message instanceof Error) return undefined;
  if ("method" in message && message.method === METHOD.produce.name) {
    const fault = runFault(manifest, message.params);
    if (fault !== undefined)
      return {
        answer: isRequest(message)
          ? JSON.stringify(
              failure(
                message.id,
                ErrorCodes.InvalidParams,
                fault.length > FAULT_CHARS ? `${fault.slice(0, FAULT_CHARS - 1)}…` : fault,
              ),
            )
          : undefined,
      };
  }
  try {
    return { pass: encodeFrame(JSON.stringify(message)) };
  } catch {
    // Nested deeper than Node.js can write.
    return undefined;
  }
}
