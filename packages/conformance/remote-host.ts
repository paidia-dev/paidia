/**
 * A package's worker on a remote, as a `NodeWorker` (./node-host.ts): the kit
 * runs its checks through the wire of docs/protocol.md §8 with Node's own
 * `WebSocket`. The page's core does the same in a browser; this is the kit's
 * client, so that a remote is held to the protocol by the same checks as a
 * local worker.
 */
import { Listeners } from "../kernel/node.ts";
import {
  beforeSchema,
  type Hello,
  parseCloseReason,
  REMOTE_PROTOCOL,
  REMOTE_SUBPROTOCOL,
  validate,
} from "../protocol/index.ts";
import type { NodeWorker } from "./node-host.ts";

/** Where a remote is and how to start a worker on it: `checkPackage`'s and `checkExercises`' `remote`. */
export interface RemoteOptions {
  /** The remote's URL (`ws://127.0.0.1:1234/`). */
  url: string;
  /** A fresh ticket for each connection, if the remote requires one. */
  token?: () => Promise<string>;
  /** Node's own by default. */
  WebSocket?: typeof WebSocket;
  /**
   * A directory of `<id>.<build>/` holding the remote's `remote.json`: `checkPackage` checks it
   * against the manifest. The exercises do not read it.
   */
  engines?: string;
}

export interface RemoteWorker extends NodeWorker {
  /** How the remote ended the worker, once it has. */
  closedWith(): { code: number; reason: string } | undefined;
  /** The places ahead the remote reported while it queued this worker. */
  queued: number[];
}

/** What a close says, for a message: the code, and the reason's word. */
export const describeClose = (code: number, reason: string): string =>
  `closed ${code}${reason ? ` (${parseCloseReason(code, reason)?.word ?? "an unknown reason"})` : ""}`;

/** Opens one worker: hello, then the welcome; its messages are the worker's own. */
export function startRemoteWorker(
  target: RemoteOptions,
  worker: { package: string; build: string; worker: string },
): RemoteWorker {
  const Socket = target.WebSocket ?? WebSocket;
  const socket = new Socket(target.url, REMOTE_SUBPROTOCOL);
  socket.binaryType = "arraybuffer";
  const listeners = new Listeners();
  const state = { dropped: 0, welcomed: false, terminating: false };
  const queued: number[] = [];
  let closedWith: { code: number; reason: string } | undefined;
  let endedNow: () => void = () => {};
  const exited = new Promise<void>((resolve) => {
    endedNow = resolve;
  });
  const waiting: string[] = [];
  const ready = new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => {
      void (async () => {
        const hello: Hello = {
          paidia: REMOTE_PROTOCOL,
          ...worker,
          ...(target.token ? { token: await target.token() } : {}),
        };
        socket.send(JSON.stringify(hello));
      })().catch(reject);
    });
    socket.addEventListener("message", (event) => {
      if (typeof event.data !== "string") {
        state.dropped++;
        return;
      }
      if (state.welcomed) {
        listeners.emit(event.data);
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(event.data);
      } catch {
        reject(new Error("the remote's first frame is not JSON"));
        return;
      }
      const frame = validate(beforeSchema, parsed);
      if (!frame.ok) {
        reject(new Error("the remote's first frame is neither queued nor a welcome"));
        return;
      }
      // Its own key: a `queued` on `Object.prototype` makes no welcome a place in a queue.
      const before = frame.value;
      if (Object.hasOwn(before, "queued")) queued.push((before as { queued: number }).queued);
      else {
        state.welcomed = true;
        resolve();
        for (const message of waiting.splice(0)) socket.send(message);
      }
    });
    socket.addEventListener("close", (event) => {
      closedWith = { code: event.code, reason: event.reason };
      reject(new Error(`the remote ${describeClose(event.code, event.reason)} before the welcome`));
      endedNow();
    });
    socket.addEventListener("error", () => {
      reject(new Error("the socket did not open"));
    });
  });
  ready.catch(() => {});
  return {
    channel: {
      send: (message) => {
        if (state.welcomed) socket.send(message);
        else waiting.push(message);
      },
      subscribe: listeners.add,
      unsubscribe: listeners.delete,
    },
    ready,
    exited,
    refused: [],
    get dropped() {
      return state.dropped;
    },
    closedWith: () => (state.terminating ? undefined : closedWith),
    queued,
    terminate: async () => {
      state.terminating = true;
      if (socket.readyState === socket.CLOSED) return;
      socket.close(1000);
      await Promise.race([exited, new Promise((r) => setTimeout(r, 3000))]);
    },
  };
}

/**
 * Opens a socket, sends `first` (nothing when undefined), and says how the
 * remote closed it: for the kit's refusal checks.
 */
export function probeClose(
  target: RemoteOptions,
  first: string | undefined,
  timeoutMs = 10_000,
): Promise<{ code: number; reason: string } | undefined> {
  const Socket = target.WebSocket ?? WebSocket;
  return new Promise((resolve) => {
    const socket = new Socket(target.url, REMOTE_SUBPROTOCOL);
    const timer = setTimeout(() => {
      socket.close(1000);
      resolve(undefined);
    }, timeoutMs);
    socket.addEventListener("open", () => {
      if (first !== undefined) socket.send(first);
    });
    socket.addEventListener("close", (event) => {
      clearTimeout(timer);
      resolve({ code: event.code, reason: event.reason });
    });
    socket.addEventListener("error", () => {});
  });
}
