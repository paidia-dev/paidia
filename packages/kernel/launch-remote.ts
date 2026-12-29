/**
 * The page's side of a remote (docs/plan.md D71, D93, docs/protocol.md §8): a
 * `Launcher` whose workers run on a machine the site operates. One WebSocket is
 * one worker: the hello (the package, its build, the worker, a ticket, and the
 * limits the page asks to lower), the remote's queue notices and welcome, then
 * one JSON-RPC message per text frame, as to a frame's worker. The engine's
 * router, timeouts and restarts do not know where a worker runs.
 *
 * Nothing here opens a socket by itself: the engine starts a worker when the
 * reader's action made it start one, and only after the reader's consent
 * (`sandbox.consent`) was recorded. A remote's words are checked as a frame's
 * worker's are (the router parses every message); a binary frame, a frame the
 * wire does not allow and a version nobody offered end the worker.
 *
 * Three waits, each with a limit of its own (D226): the site's ticket, before there is a socket,
 * since a remote drops a page that says nothing for 5 s; the worker's start, from the socket on;
 * and the remote's queue, whose length is the remote's to limit.
 *
 * What the engine does only for workers on a remote is in this chunk too, and leaves by it
 * (`WorkersState.atRemote`): `engine/again.ts` and `engine/asleep.ts`.
 */
export { askAgain, noneAgain } from "./engine/again.ts";
export { fellAsleep, resting, restChanged, usedBy, wake } from "./engine/asleep.ts";
import { PlaygroundError } from "../protocol/error.ts";
import {
  type CloseWord,
  parseCloseReason,
  REMOTE_SUBPROTOCOLS,
  readBefore,
  remoteVersion,
  type Welcome,
} from "../protocol/remote.ts";
import { type Channel, Listeners } from "./channel.ts";
import type { RemoteSettings } from "./config.ts";
import { fetchBytes } from "./fetched.ts";
import { type PolicyWatch, watchPolicy } from "./policy.ts";
import type { Launched, Launcher } from "./sandbox.ts";

/** How long a worker may take to get its welcome when the manifest says nothing: a cold start. */
export const REMOTE_START_MS = 30_000;

/** How long the site's own ticket endpoint may take. */
export const TICKET_MS = 30_000;

/**
 * How long a remote that has the page in its queue may say nothing. It ends the wait itself, long
 * before (`queueSeconds`): this is for one that never answers again.
 */
export const QUEUE_MS = 600_000;

/**
 * What a ticket is made of: a token as an `Authorization` header takes it, no longer than the wire does
 * (`helloSchema`). A page of HTML, a sentence and a ticket in the quotes of JSON are none.
 */
const TICKET = /^[\w.~+/=-]{1,2048}$/;

/**
 * A ticket from an address of the page's own origin (`RemoteConfig.ticket`), with the page's cookies for it.
 * `same-origin` makes the browser fail an answer that leads to another origin, before it asks there.
 */
async function ticketAt(address: string): Promise<string> {
  const url = new URL(address);
  const get = () => fetch(url, { mode: "same-origin", cache: "no-store" });
  return new TextDecoder().decode(await fetchBytes(url, { name: url.pathname, get }));
}

/**
 * A remote that would not take the worker, or ended it: the error carries what the close
 * said, so that a page can tell maintenance (try again, or use a browser variant) from a
 * limit that ended a run.
 */
export class RemoteRefusal extends PlaygroundError {
  /** The WebSocket close code, 0 when the connection never opened. */
  readonly closeCode: number;
  /** The word of the fixed list the remote gave as the reason, if it gave a valid one. */
  readonly word: CloseWord | undefined;
  /** How long the remote asks the page to wait, in seconds. */
  readonly retrySeconds: number | undefined;

  /** `why`: what the page knows of a connection that never opened. */
  constructor(host: string, closeCode: number, reason: string, why?: string) {
    const parsed = parseCloseReason(closeCode, reason);
    const word = parsed?.word;
    const retry = parsed?.retrySeconds;
    super(
      closeCode === 0 || closeCode === 1006 || closeCode === 1005 || closeCode === 1001
        ? "remote-failed"
        : "remote-refused",
      describeClose(host, closeCode, word, retry) + (why === undefined ? "" : `: ${why}`),
    );
    this.name = "RemoteRefusal";
    this.closeCode = closeCode;
    this.word = word;
    this.retrySeconds = retry;
  }
}

function describeClose(
  host: string,
  code: number,
  word: CloseWord | undefined,
  retry: number | undefined,
): string {
  const wait = retry === undefined ? "" : `; try again in ${retry} s`;
  switch (word) {
    case "maintenance":
      return `the remote ${host} is in maintenance${wait}`;
    case "queue-full":
    case "queue-timeout":
    case "busy-sockets":
      return `the remote ${host} has no room just now${wait}`;
    case "bad-hello":
    case "protocol":
      return `the remote ${host} did not understand this page (${word}): the two are of versions that do not fit`;
    case "late-hello":
      return `the remote ${host} heard nothing from this page in time`;
    case "ticket":
      return `the remote ${host} did not accept the site's ticket`;
    case "origin":
      return `the remote ${host} does not list this page's origin`;
    case "unknown-build":
      return `the remote ${host} does not hold this build of the package`;
    case "unknown-worker":
      return `the remote ${host} has no such worker in this package`;
    case "no-runtime":
      return `the remote ${host} has nothing that runs this worker`;
    case "client-limit":
    case "rate":
      return `the remote ${host} limits this client (${word})${wait}`;
    case "start":
    case "exited":
      return `the worker on the remote ${host} could not start or stopped (${word})`;
    case "draining":
      return `the remote ${host} is stopping${wait}`;
    case "memory":
    case "cpu":
    case "processes":
    case "output":
    case "time":
    case "idle":
      return `the remote ${host} ended the session: its ${word} limit`;
    case undefined:
      break;
    default:
      // Each word of the list has its sentence: a new one fails here to compile.
      return word satisfies never;
  }
  return code === 0 || code === 1006
    ? `could not connect to the remote ${host}`
    : `the remote ${host} closed the connection (${code})`;
}

/** What a page needs of a WebSocket: the standard class, or a stand-in in tests. */
export type SocketConstructor = new (
  url: string,
  protocols: string[],
) => {
  readonly protocol: string;
  readonly readyState: number;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number; reason: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
};

export interface RemoteLauncherOptions {
  /** The package: its id, and the sha256 (hex) of its `manifest.json`. */
  package: { id: string; build: string };
  /** A worker's cold-start budget in ms (the manifest's `remote.startMs`), the remote's queue not counted. */
  startMs?: (worker: string) => number | undefined;
  /** The remote has no room yet: the place in the line, 1 for the next one in. */
  onQueued?: (place: number) => void;
  /** A worker was welcomed. */
  onWelcome?: (welcome: Welcome) => void;
  /** The WebSocket class (default: the page's). */
  socket?: SocketConstructor;
}

const OPEN = 1;
const CONNECTING = 0;
const CLOSED = 3;
/**
 * The code of a close the page makes because the remote broke the wire or a limit: a WebSocket
 * takes only 1000 and 3000 to 4999 from a script, and throws on any other.
 */
const CLOSE_WIRE = 4002;

/** Closes a socket; one that throws on the close is already gone. */
function closeSocket(socket: InstanceType<SocketConstructor>, code: number): void {
  try {
    if (socket.readyState === OPEN || socket.readyState === CONNECTING) socket.close(code);
  } catch {
    // The failure handlers and `ready` settle on the launcher's own state, not on this.
  }
}

/**
 * The launcher of one package's workers on `remote`. A worker's `start` opens its WebSocket;
 * the entry, the module flag and the files the frame's launcher takes mean nothing here: the
 * remote holds the package.
 */
export function remoteLauncher(remote: RemoteSettings, options: RemoteLauncherOptions): Launcher {
  const Socket = options.socket ?? (globalThis.WebSocket as unknown as SocketConstructor);
  const running = new Set<{ stop(): void }>();
  const encoder = new TextEncoder();
  return {
    start(worker): Launched {
      const listeners = new Listeners();
      const failedHandlers: ((message: string, error: PlaygroundError) => void)[] = [];
      let settle!: { resolve(): void; reject(error: Error): void };
      const ready = new Promise<void>((resolve, reject) => {
        settle = { resolve, reject };
      });
      ready.catch(() => {});
      let phase: "connecting" | "open" | "closed" = "connecting";
      let version: 1 | 2 | undefined;
      let upLimit = Number.POSITIVE_INFINITY;
      let socket: InstanceType<SocketConstructor> | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let policy: PolicyWatch | undefined;

      /** Nothing more comes of it: the socket goes, and whatever waited. Says what it was. */
      const over = (code: number) => {
        const was = phase;
        phase = "closed";
        clearTimeout(timer);
        policy?.end();
        running.delete(handle);
        if (socket) closeSocket(socket, code);
        return was;
      };
      const end = (error: PlaygroundError, code = 1000): void => {
        if (phase === "closed") return;
        if (over(code) === "connecting") settle.reject(error);
        else for (const h of failedHandlers) h(error.message, error);
      };
      /** The wait that goes on has `ms` left, then the worker's start fails with what `late` says. */
      const within = (ms: number, late: () => PlaygroundError): void => {
        clearTimeout(timer);
        timer = setTimeout(() => end(late()), ms);
      };
      const ticketFailed = (why: string, options?: { cause: unknown }) =>
        new PlaygroundError("remote-refused", `the site's ticket endpoint ${why}`, {}, options);

      const connect = (ticket?: string): void => {
        if (phase === "closed") return;
        policy = watchPolicy("connect-src", new URL(remote.url));
        try {
          socket = new Socket(remote.url, [...REMOTE_SUBPROTOCOLS]);
        } catch (cause) {
          // Firefox and WebKit throw where the page's policy refuses the address.
          return void unreached(0, cause);
        }
        within(
          options.startMs?.(worker) ?? REMOTE_START_MS,
          () =>
            new PlaygroundError(
              "remote-failed",
              `the remote ${remote.host} did not start the worker in time`,
            ),
        );
        hear(socket, ticket);
      };
      /** The socket never opened: said at once, with the policy's part in it if there was one. */
      const unreached = async (code: number, cause?: unknown): Promise<void> => {
        const why =
          (await policy?.refused()) ?? (cause instanceof Error ? cause.message : undefined);
        end(new RemoteRefusal(remote.host, code, "", why));
      };

      const hear = (socket: InstanceType<SocketConstructor>, ticket: string | undefined): void => {
        let opened = false;
        socket.onopen = () => {
          opened = true;
          policy?.end();
          if (phase === "closed") return;
          version = remoteVersion(socket.protocol);
          if (version === undefined)
            return end(
              new PlaygroundError(
                "remote-failed",
                `the remote ${remote.host} chose a protocol this page did not offer`,
              ),
              CLOSE_WIRE,
            );
          socket.send(
            JSON.stringify({
              paidia: version,
              package: options.package.id,
              build: options.package.build,
              worker,
              ...(ticket === undefined ? {} : { ticket }),
              // Lowering a limit is version 2's; version 1 asks for nothing.
              ...(version >= 2 && remote.limits && Object.keys(remote.limits).length > 0
                ? { limits: remote.limits }
                : {}),
            }),
          );
        };

        socket.onmessage = (event) => {
          if (phase === "closed") return;
          // The wire is text: a binary frame is not the remote's.
          if (typeof event.data !== "string")
            return end(
              new PlaygroundError("remote-failed", `the remote ${remote.host} sent a binary frame`),
              CLOSE_WIRE,
            );
          if (phase === "open") return void listeners.emit(event.data);
          const before = readBefore(event.data);
          if (before === undefined || before.paidia !== version)
            return end(
              new PlaygroundError(
                "remote-failed",
                `the remote ${remote.host} spoke out of turn before its welcome`,
              ),
              CLOSE_WIRE,
            );
          // The remote's own key: a `queued` on `Object.prototype` holds no welcome back.
          if (Object.hasOwn(before, "queued")) {
            // From here on the remote counts, and ends the wait itself; the next frame is a new place, or the welcome.
            within(
              QUEUE_MS,
              () =>
                new PlaygroundError(
                  "remote-failed",
                  `the remote ${remote.host} left the page in its queue and said nothing more`,
                ),
            );
            return void options.onQueued?.((before as { queued: number }).queued);
          }
          const welcome = before as Exclude<typeof before, { queued: number }>;
          phase = "open";
          clearTimeout(timer);
          upLimit = welcome.limits.upBytes;
          settle.resolve();
          options.onWelcome?.(welcome);
        };

        socket.onclose = (event) => {
          if (phase === "closed") return;
          if (opened) end(new RemoteRefusal(remote.host, event.code, event.reason));
          else void unreached(event.code);
        };
        // A page's policy that refuses the address leaves Chromium's socket closed, with no `close` after this.
        socket.onerror = () => {
          if (!opened && socket.readyState === CLOSED) void unreached(0);
        };
      };

      const channel: Channel = {
        send: (message) => {
          if (phase !== "open" || socket?.readyState !== OPEN) return;
          // A frame over what the remote takes ends the worker, as it would there.
          if (message.length * 3 > upLimit && encoder.encode(message).byteLength > upLimit)
            return end(
              new PlaygroundError(
                "remote-failed",
                `a message to the remote ${remote.host} is over its limit of ${upLimit} bytes`,
              ),
              CLOSE_WIRE,
            );
          socket.send(message);
        },
        subscribe: listeners.add,
        unsubscribe: listeners.delete,
      };
      const handle = {
        stop: () => {
          // The engine stopped it: no failure to report.
          if (over(1000) === "connecting") settle.reject(new Error("stopped"));
        },
      };
      running.add(handle);
      const { ticket } = remote;
      if (ticket) {
        // Before the socket: a remote waits 5 s for the hello that holds it.
        within(TICKET_MS, () => ticketFailed(`did not answer within ${TICKET_MS / 1000} s`));
        void (async () => (typeof ticket === "string" ? ticketAt(ticket) : ticket()))().then(
          (given: unknown) => {
            // Many a server ends a text with a line break.
            const text = typeof given === "string" ? given.trim() : "";
            if (TICKET.test(text)) connect(text);
            else
              end(
                ticketFailed(
                  "gave something that is no ticket: it answers with the ticket alone, as plain text",
                ),
              );
          },
          (cause: unknown) =>
            end(
              ticketFailed(`failed: ${cause instanceof Error ? cause.message : String(cause)}`, {
                cause,
              }),
            ),
        );
      } else connect();
      return {
        channel,
        ready,
        refused: [],
        onFailed: (handler) => failedHandlers.push(handler),
        stop: handle.stop,
      };
    },
    close() {
      for (const worker of [...running]) worker.stop();
    },
  };
}
