/**
 * A package's workers on a remote (docs/protocol.md §8), under Node.js with its own `WebSocket`:
 * one as a `NodeWorker` (./node-host.ts), for the kit's checks, and all of them as an engine's
 * launcher, for `startPackage` (./language.ts). The page's core does the same in a browser; this is
 * the kit's client, so that a remote is held to the protocol by the same checks as a local worker.
 */
import { type Launched, type Launcher, Listeners } from "../kernel/node.ts";
import {
  beforeSchema,
  type Hello,
  PlaygroundError,
  parseCloseReason,
  REMOTE_PROTOCOL,
  REMOTE_SUBPROTOCOL,
  validate,
} from "../protocol/index.ts";
import { make, object, optional, string } from "../protocol/schema.ts";
import type { NodeWorker } from "./node-host.ts";

/**
 * Where a remote is and how to start a worker on it: `checkPackage`'s, `checkExercises`' and
 * `startPackage`'s `remote`.
 */
export interface RemoteOptions {
  /** The remote's URL (`ws://127.0.0.1:1234/`). */
  url: string;
  /** A fresh ticket for each connection, if the remote requires one. */
  ticket?: () => Promise<string>;
  /** Node's own by default. */
  WebSocket?: typeof WebSocket;
  /**
   * A directory of `<id>.<build>/` holding the remote's `remote.json`: `checkPackage` checks it
   * against the manifest. The exercises and `startPackage` do not read it.
   */
  engines?: string;
}

/** A worker, and how its remote ended it. */
export interface Ended {
  package: string;
  build: string;
  worker: string;
  code: number;
  /** The close's reason, as it was sent. */
  reason: string;
}

/**
 * What the log of a remote that this process started (./engines.ts) says of a worker that it ended, by the
 * remote's URL: it goes into the failure's message. A remote tells its client the code alone.
 */
export const LOGS = new Map<string, (ended: Ended) => Promise<string | undefined>>();

/** How a remote closed a socket, and what its log says of it. */
interface Closed {
  code: number;
  reason: string;
  why?: string | undefined;
}

/** A function, such as `remote.ticket` or `remote.WebSocket`. */
export const fn = make("function", (value, path, issues) => {
  if (typeof value === "function") return true;
  issues.push({ path, message: "expected a function" });
  return false;
});

/** `RemoteOptions`, checked where an option names one: every key it has, and no other. */
export const remoteOptions = object(
  {
    url: string(),
    ticket: optional(fn),
    WebSocket: optional(fn),
    engines: optional(string()),
  },
  { strict: true },
);

export interface RemoteWorker extends NodeWorker {
  /** How the remote ended the worker, once it has. */
  closedWith(): Closed | undefined;
  /** The places in the line that the remote reported while this worker waited: 1 is the next one in. */
  queued: number[];
}

/** What a close says, for a message: the code, the reason's word, `when` it came, and what the log says. */
export const describeClose = ({ code, reason, why }: Closed, when = ""): string =>
  `closed ${code}${reason ? ` (${parseCloseReason(code, reason)?.word ?? "an unknown reason"})` : ""}${when}${why ? `: ${why}` : ""}`;

/**
 * Settles once one of the workers `started` ended, with why: its own words, or how the remote closed it.
 * It answers nothing more, so what waits for it need not wait its patience.
 */
export const firstEnded = (
  started: readonly { worker: { id: string }; node: NodeWorker }[],
): Promise<Error> =>
  Promise.race(
    started.map(async ({ worker, node }) => {
      const error = await node.exited;
      const closed = "closedWith" in node ? (node as RemoteWorker).closedWith() : undefined;
      const how = closed ? `the remote ${describeClose(closed)}` : error?.message;
      return new Error(`worker ${worker.id}: ${how ?? "it ended"}`);
    }),
  );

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
  let closedWith: Closed | undefined;
  let endedNow: () => void = () => {};
  const exited = new Promise<undefined>((resolve) => {
    endedNow = () => resolve(undefined);
  });
  const waiting: string[] = [];
  const ready = new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => {
      void (async () => {
        const hello: Hello = {
          paidia: REMOTE_PROTOCOL,
          ...worker,
          ...(target.ticket ? { ticket: await target.ticket() } : {}),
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
    socket.addEventListener("close", ({ code, reason }) => {
      const closed: Closed = { code, reason };
      closedWith = closed;
      const end = () => {
        reject(new Error(`the remote ${describeClose(closed, " before the welcome")}`));
        endedNow();
      };
      const log = LOGS.get(target.url);
      if (state.terminating || !log) return end();
      void log({ ...worker, code, reason })
        .then((why) => {
          closed.why = why;
        })
        .catch(() => {})
        .then(end);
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

/** A launcher whose workers run on a remote, and the end of every worker it stopped. */
export interface RemoteLauncher extends Launcher {
  /** Resolves once every worker this launcher stopped has closed its socket. */
  stopped(): Promise<void>;
  /** Why the remote last refused a worker, if it did. */
  refusal(): unknown;
}

/**
 * The engine's launcher for a remote under Node.js (D162), as the page's is in a browser: each
 * worker the engine places there is one socket (`startRemoteWorker`) for the package's build, the
 * hash of the `manifest.json` the caller read. A worker the remote ends by itself is a failure
 * the engine hears of, with the remote's reason; the engine's restart asks the remote again.
 */
export function remoteLauncher(
  target: RemoteOptions,
  build: { package: string; build: string },
): RemoteLauncher {
  const ending = new Set<Promise<void>>();
  let refusal: unknown;
  return {
    start(id): Launched {
      const worker = startRemoteWorker(target, { ...build, worker: id });
      let stopped = false;
      return {
        channel: worker.channel,
        // As the page's launcher says it: a close the remote chose is a refusal, any other a failure.
        ready: worker.ready.catch((error: unknown) => {
          const ended = worker.closedWith();
          refusal = new PlaygroundError(
            ended && ended.code >= 4000 ? "remote-refused" : "remote-failed",
            error instanceof Error ? error.message : String(error),
            {},
            { cause: error },
          );
          throw refusal;
        }),
        onFailed: (handler) =>
          void worker.exited.then(() => {
            if (stopped) return;
            const ended = worker.closedWith();
            handler(ended ? `the remote ${describeClose(ended)}` : "the worker ended");
          }),
        refused: worker.refused,
        stop: () => {
          stopped = true;
          const end = worker.terminate().catch(() => {});
          ending.add(end);
          void end.finally(() => ending.delete(end));
        },
      };
    },
    close: () => {},
    stopped: async () => {
      await Promise.all(ending);
    },
    refusal: () => refusal,
  };
}
