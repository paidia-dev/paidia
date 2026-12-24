// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The supervisor: the wire of docs/protocol.md §8 on Node. One WebSocket is
 * one worker. A hello names a package build and a worker; the supervisor
 * admits it (the queue and the caps, ./admission.ts), starts one process in a
 * sandbox (./sandbox.ts), sends the welcome, and then relays text frames to
 * the process's stdin and its stdout back, as JSON-RPC with LSP framing. It
 * parses no JSON-RPC, runs no package code and keeps no message of the page; what it logs is
 * ./log.ts.
 *
 * Origin, ticket, limits and close codes are the protocol layer's
 * (`packages/protocol/remote.ts`); this file is the machine around them, and one
 * connection's part of it is a session (./session.ts).
 */
import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer } from "ws";
import {
  CloseCodes,
  type CloseWord,
  type Info,
  MIN_SECRET_BYTES,
  REMOTE_SUBPROTOCOLS,
} from "../protocol/index.ts";
import { Admission } from "./admission.ts";
import { isLoopbackHost, trustedList } from "./address.ts";
import { memoryBudget, tasksBudget } from "./cgroup.ts";
import { loadEngines } from "./engines.ts";
import {
  CONSTANTS,
  type Constants,
  checkTasks,
  floorFaults,
  JAIL_LIMITS,
  jailsWithin,
  type LimitSettings,
  limitsWith,
  type RemoteLimits,
} from "./limits.ts";
import { type LogEvent, logTo, Refusals } from "./log.ts";
import type { Sandbox } from "./sandbox.ts";
import { headerOf, Session, type SessionContext, type SessionHandle } from "./session.ts";
import { originFaults, readSettings, TICKETS_UNSAID } from "./settings.ts";

/** Where this software's source is: the welcome says so by default (the AGPL's duty to its users). */
export const SOURCE = "https://github.com/paidia-dev/paidia";
/**
 * This package's version, from the manifest it ships with: `package.json` beside the compiled
 * files in the npm package (`@paidia/remote`), the root's `paidia.version` in the repository.
 */
export const VERSION: string = (() => {
  for (const file of ["./package.json", "../../package.json"]) {
    try {
      const manifest = JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8")) as {
        name?: string;
        version?: string;
        paidia?: { version?: string };
      };
      const version =
        manifest.name === "@paidia/remote" ? manifest.version : manifest.paidia?.version;
      if (version) return version;
    } catch {
      // the other place
    }
  }
  throw new Error("the remote cannot find its package.json");
})();

/** Who may start an engine, and the secrets that sign the tickets. */
export interface Tickets {
  /** At least 16 bytes. */
  secret: Uint8Array;
  /** A second secret whose tickets are good too, while a site moves from it to the new one. */
  previousSecret?: Uint8Array;
  /** Whether a hello without a ticket is refused (default true). */
  required?: boolean;
}

/** A remote in a program of your own. What the settings file has too (./settings.ts) has its name here. */
export interface RemoteOptions {
  /** Directories of `<id>.<build>/` (./engines.ts). */
  engines: string[];
  /**
   * The host paths a jail may mount read-only from (default: the Nix store): an engine whose
   * closure entry resolves elsewhere is refused at start. Each entry is absolute, written
   * plainly and no symlink (`checkMounts`, ./engines.ts).
   */
  mounts?: string[];
  /** Exact origins; `*` is refused. A client that sends no Origin (not a browser) is let in. */
  origins: string[];
  sandbox: Sandbox;
  /** What the operator sets (./limits.ts); an unknown key or a number out of its range throws. */
  limits?: LimitSettings;
  /** Who may start an engine: the readers with a ticket of these secrets, or with `"off"` anyone. */
  tickets: Tickets | "off";
  /** The URL pages reach the remote at (`wss://run.example.org/`), the ticket's `aud`; needed with `tickets`. */
  publicUrl?: string | (() => string);
  /** CIDR ranges of the proxies whose `X-Forwarded-For` is believed. */
  trustedProxies?: string[];
  /** Where the source is, for the welcome and `info`; default this repository; `false` for none. */
  source?: string | false;
  /** The path the remote answers on (default `/`). */
  path?: string;
  /** Start in maintenance: new hellos are refused with 4503 `maintenance` (D93). */
  maintenance?: boolean;
  /** Takes each event of the log (docs/remote.md). Without it a warning goes to `console.warn`. */
  log?: (event: LogEvent) => void;
  /** Whether a session's event holds what its engine wrote to stderr (default false). */
  logStderr?: boolean;
}

/** What a remote does now: `paidia-remote status --json`. */
export interface RemoteStatus {
  version: string;
  /** When it started (ISO 8601). */
  started: string;
  /** Whether new sessions are refused. */
  maintenance: boolean;
  /** The connections open: the sessions that run or wait, and those whose hello has not come. */
  sessions: number;
  /** The jails that run, and the sessions that wait for one. */
  running: number;
  waiting: number;
  /** The memory the running jails are promised together. */
  promisedMemoryMiB: number;
  /** The limits in force. */
  limits: RemoteLimits;
  /** The refusals since the start, by the word the page was told. */
  refused: Partial<Record<CloseWord, number>>;
}

export interface Remote {
  /** Takes a WebSocket upgrade for this remote's path; false if the request is not for it. */
  handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): boolean;
  /** Answers `GET <path>info`; undefined for any other request. */
  handle(request: Request): Promise<Response | undefined>;
  /** The engines it holds, each as `<id>.<build>`. */
  engines(): string[];
  /** What it does now. */
  status(): RemoteStatus;
  /**
   * Turns maintenance on or off: while on, a new connection is closed
   * 4503 `maintenance; retry=<s>` and `GET info` says so; running sessions finish.
   */
  setMaintenance(on: boolean): void;
  /**
   * Maintenance on, then waits `waitSeconds` (default 30) for the sessions to end and ends the
   * rest with 4512: a deploy or a shutdown. Whether none was left to end. It stays in maintenance.
   */
  drain(options?: { waitSeconds?: number }): Promise<boolean>;
  /** Ends every session at once and stops. */
  close(): Promise<void>;
}

const MiB = 1024 * 1024;

const abort = (socket: Duplex, status: string) => {
  socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
};

/** Checks what a remote needs to be told, before anything starts. */
function checkOptions({ origins, sandbox, tickets, publicUrl, ...options }: RemoteOptions): void {
  const [fault] = originFaults(origins);
  if (fault !== undefined) throw new Error(fault);
  if (sandbox.unsafe && (tickets === undefined || tickets === "off" || tickets.required === false))
    throw new Error(
      `the ${sandbox.name} jail needs a ticket secret, and a ticket of every reader (tickets)`,
    );
  if (tickets === undefined) throw new Error(TICKETS_UNSAID);
  if (sandbox.unsafe && options.trustedProxies?.length)
    throw new Error(
      `the ${sandbox.name} jail takes no trustedProxies: it listens on loopback only`,
    );
  if (tickets === "off") return;
  // A program without the types may hand in anything; a secret that is none would refuse every ticket.
  const given: unknown = tickets;
  if (typeof given !== "object" || given === null)
    throw new TypeError('tickets is "off" or { secret, previousSecret?, required? }');
  for (const name of ["secret", "previousSecret"] as const) {
    const secret: unknown = tickets[name];
    if (secret === undefined && name === "previousSecret") continue;
    if (!(secret instanceof Uint8Array))
      throw new TypeError(`tickets.${name} is a Uint8Array: the key's bytes`);
    if (secret.byteLength < MIN_SECRET_BYTES)
      throw new Error(`tickets.${name} is shorter than ${MIN_SECRET_BYTES} bytes`);
  }
  const required: unknown = tickets.required;
  if (required !== undefined && typeof required !== "boolean")
    throw new TypeError("tickets.required is true or false");
  if (publicUrl === undefined) throw new Error("tickets need publicUrl: the remote's own URL");
}

/** A remote over directories of engines, for a server of your own; `listen()` brings the server. */
export const serveEngines = (options: RemoteOptions): Promise<Remote> => serveWith(options, {});

/** `serveEngines`, with some of the constants another number: for this package's tests. */
export async function serveWith(options: RemoteOptions, over: Partial<Constants>): Promise<Remote> {
  checkOptions(options);
  const constants = { ...CONSTANTS, ...over };
  const { sandbox, tickets } = options;
  const log = logTo(options.log);
  const started = new Date().toISOString();
  await sandbox.prepare?.((message) => log({ event: "warning", message }));
  const read = readLimitSettings(options.limits);
  // A sandbox that contains nothing limits no jail's tasks.
  const tasks = sandbox.unsafe ? Infinity : await tasksBudget();
  const memory = await memoryBudget();
  // Jails are admitted so that their default memory, and their tasks at the cap, fit the service's.
  const limits = limitsWith(read, ({ defaults, caps }) =>
    Math.min(
      2 * availableParallelism(),
      Math.floor(memory / (defaults.memoryMiB * MiB)),
      jailsWithin(caps.pids, tasks),
    ),
  );
  checkTasks(limits, tasks);
  const engines = await loadEngines(
    options.engines,
    options.mounts ? { mounts: options.mounts } : {},
  );
  for (const [name, engine] of engines)
    for (const [worker, entry] of Object.entries(engine.spec.workers)) {
      if ((entry.limits?.pids ?? 0) > limits.caps.pids)
        log({
          event: "warning",
          message: `engine ${name}: worker ${worker} needs ${entry.limits?.pids} processes, above limits.caps.pids (${limits.caps.pids}): its sessions are refused (4507 processes)`,
        });
      // An engine may be newer than this remote, so the key is no fault; an old or misspelt one must show.
      for (const key of Object.keys(entry.limits ?? {}))
        if (!Object.hasOwn(JAIL_LIMITS, key))
          log({
            event: "warning",
            message: `engine ${name}: worker ${worker} asks for limits.${key}, which this remote does not know: it has no effect`,
          });
    }
  const trusted = options.trustedProxies ? trustedList(options.trustedProxies) : undefined;
  const source = options.source === false ? undefined : (options.source ?? SOURCE);
  const path = options.path ?? "/";
  const admission = new Admission(limits, constants);
  const refusals = new Refusals();
  const wss = new WebSocketServer({
    noServer: true,
    // A peer that does not finish the closing handshake is cut off, whoever began it.
    ...{ closeTimeout: CLOSE_MS },
    maxPayload: constants.upBytes,
    perMessageDeflate: false,
    // The newest version both sides know.
    handleProtocols: (protocols) => REMOTE_SUBPROTOCOLS.find((p) => protocols.has(p)) ?? false,
  });
  const open = new Set<SessionHandle>();
  let maintenance = options.maintenance === true;

  const { publicUrl } = options;
  const context: SessionContext = {
    origins: options.origins,
    logStderr: options.logStderr === true,
    log,
    refusals,
    limits,
    constants,
    sandbox,
    tickets: tickets === "off" ? undefined : tickets,
    engines,
    trusted,
    source,
    admission,
    publicUrl: () => (typeof publicUrl === "function" ? publicUrl() : (publicUrl ?? "")),
    open,
    maintenance: () => maintenance,
  };

  return {
    handleUpgrade(request, socket, head) {
      if (requestPath(request.url) !== path) return false;
      // The subprotocol is the version: a client that does not offer it fails the handshake.
      const offered = (headerOf(request, "sec-websocket-protocol") ?? "")
        .split(",")
        .map((p) => p.trim());
      if (!REMOTE_SUBPROTOCOLS.some((p) => offered.includes(p))) {
        abort(socket, "400 Bad Request");
        return true;
      }
      // A plain process runs what a worker runs: a page on another name must not reach it (DNS rebinding).
      if (sandbox.unsafe && !isLoopbackHost(headerOf(request, "host"))) {
        abort(socket, "403 Forbidden");
        return true;
      }
      // A proxy on this machine would make every client loopback: the plain process takes none.
      if (
        sandbox.unsafe &&
        (headerOf(request, "x-forwarded-for") || headerOf(request, "forwarded"))
      ) {
        abort(socket, "403 Forbidden");
        return true;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        new Session(context, ws, request);
      });
      return true;
    },
    async handle(request) {
      const url = new URL(request.url);
      if (request.method !== "GET" || url.pathname !== `${path}info`) return undefined;
      const info: Info = {
        "paidia-remote": 1,
        version: VERSION,
        engines: [...engines.values()].map((e) => ({ id: e.id, build: e.build })),
        ...(source === undefined ? {} : { source }),
        ...(maintenance ? { maintenance: true } : {}),
      };
      return Response.json(info, { headers: { "Cache-Control": "no-store" } });
    },
    engines: () => [...engines.keys()],
    status: () => ({
      version: VERSION,
      started,
      maintenance,
      sessions: open.size,
      running: admission.running,
      waiting: admission.waiting,
      promisedMemoryMiB: admission.promisedMiB,
      limits: structuredClone(limits),
      refused: { ...refusals.counts },
    }),
    setMaintenance(on) {
      maintenance = on;
    },
    async drain({ waitSeconds = 30 } = {}) {
      maintenance = true;
      const deadline = Date.now() + waitSeconds * 1000;
      while (open.size > 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
      const rest = [...open];
      for (const s of rest) s.shutdown(CloseCodes.draining, "draining", 30);
      await Promise.all(rest.map((s) => s.finished()));
      return rest.length === 0;
    },
    async close() {
      maintenance = true;
      const rest = [...open];
      for (const s of rest) s.shutdown(CloseCodes.goingAway, "");
      await Promise.all(rest.map((s) => s.finished()));
      wss.close();
    },
  };
}

/** How long a peer may take to answer a close, or to end the connection once it asked for one. */
const CLOSE_MS = 3000;

/** `limits` checked, as the settings file's are; a fault names the key. */
function readLimitSettings(limits: LimitSettings | undefined): LimitSettings {
  if (limits === undefined) return {};
  const read = readSettings({ limits }, "serveEngines").limits ?? {};
  const [fault] = floorFaults(read);
  if (fault !== undefined) throw new Error(fault);
  return read;
}

/** The path of a request target in origin form; undefined for any other form or one that does not parse. */
export function requestPath(target: string | undefined): string | undefined {
  if (target === undefined || !target.startsWith("/") || target.startsWith("//")) return undefined;
  try {
    return new URL(target, "http://placeholder").pathname;
  } catch {
    return undefined;
  }
}
