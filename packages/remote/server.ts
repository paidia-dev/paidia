// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The supervisor: the wire of docs/protocol.md §8 on Node. One WebSocket is
 * one worker. A hello names a package build and a worker; the supervisor
 * admits it (the queue and the caps, ./admission.ts), starts one process in a
 * sandbox (./sandbox.ts), sends the welcome, and then relays text frames to
 * the process's stdin and its stdout back, as JSON-RPC with LSP framing. It
 * holds a run to the package's manifest (./inputs.ts), runs no package code and keeps no message of the page; what it logs is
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
import { serviceBudget } from "./cgroup.ts";
import { loadEngines } from "./engines.ts";
import {
  CONSTANTS,
  type Constants,
  fitting,
  floorFaults,
  JAIL_LIMITS,
  jailLimits,
  type LimitSettings,
  limitsWith,
  mostPids,
  needOf,
  type RemoteLimits,
  roomFor,
} from "./limits.ts";
import { type LogEvent, logTo, Refusals, type StartEvent } from "./log.ts";
import type { Sandbox } from "./sandbox.ts";
import { clearDeadFolders } from "./scratch.ts";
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
  /**
   * The places taken, and the sessions that wait for one: by the jails that run, and for a few
   * seconds at most by a session that has ended and whose connection is not gone yet.
   */
  running: number;
  waiting: number;
  /** The memory the running jails are promised together. */
  promisedMemoryMiB: number;
  /** The processes and threads they may have together. */
  promisedPids: number;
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

/** Whether this process has looked for the folders of dead ones. */
let tidied = false;

/** A remote over directories of engines, for a server of your own; `listen()` brings the server. */
export const serveEngines = async (options: RemoteOptions): Promise<Remote> =>
  (await serveWith(options, {})).remote;

/**
 * `serveEngines`, with some of the constants another number: for this package's tests. What can fail
 * comes before the first session, in this order: the settings, the engines, the limits, a jail.
 */
export async function serveWith(
  options: RemoteOptions,
  over: Partial<Constants>,
): Promise<{ remote: Remote; fit: StartEvent["fit"] }> {
  checkOptions(options);
  const constants = { ...CONSTANTS, ...over };
  const { sandbox, tickets } = options;
  const log = logTo(options.log);
  const started = new Date().toISOString();
  const warn = (message: string) => log({ event: "warning", message });
  const read = readLimitSettings(options.limits);
  const engines = await loadEngines(options.engines, {
    ...(options.mounts ? { mounts: options.mounts } : {}),
    jailed: !sandbox.unsafe,
    warn,
  });
  // A sandbox that contains nothing limits no jail's tasks.
  const service = sandbox.unsafe
    ? { ...(await serviceBudget()), tasks: Infinity }
    : ((await sandbox.budget?.()) ?? (await serviceBudget()));
  const limits = limitsWith(read, roomFor(service, read.jails ?? 2 * availableParallelism()));
  const fit: Record<string, number> = {};
  for (const [name, engine] of engines) {
    const workers = Object.entries(engine.spec.workers);
    fit[name] = Math.min(
      limits.jails,
      ...workers.map(([, entry]) => fitting(limits, entry.limits ?? {})),
    );
    for (const [worker, { limits: asked = {} }] of workers) {
      const says = (what: string) => warn(`engine ${name}: worker ${worker} ${what}`);
      if ((asked.pids ?? 0) > mostPids(limits)) {
        const [key, most] =
          limits.caps.pids > limits.totalPids
            ? ["totalPids", limits.totalPids]
            : ["caps.pids", limits.caps.pids];
        says(
          `needs ${asked.pids} processes, above limits.${key} (${most}): its sessions are refused (4507 processes)`,
        );
      }
      const { memoryMiB } = needOf(jailLimits(limits, asked));
      if (memoryMiB > limits.totalMemoryMiB)
        says(
          `needs ${memoryMiB} MiB, above limits.totalMemoryMiB (${limits.totalMemoryMiB}): it runs alone, and the service's limit may end it before its own`,
        );
      // An engine may be newer than this remote, so the key is no fault; an old or misspelt one must show.
      for (const key of Object.keys(asked))
        if (!Object.hasOwn(JAIL_LIMITS, key))
          says(`asks for limits.${key}, which this remote does not know: it has no effect`);
    }
  }
  await sandbox.prepare?.(warn);
  // Once in a process, and nothing waits for it.
  if (!tidied) void clearDeadFolders().catch(() => {});
  tidied = true;
  const trusted = options.trustedProxies ? trustedList(options.trustedProxies) : undefined;
  const source = options.source === false ? undefined : (options.source ?? SOURCE);
  const path = options.path ?? "/";
  const admission = new Admission(limits, constants);
  const refusals = new Refusals();
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: constants.upBytes,
    maxFragments: constants.messageFrames,
    perMessageDeflate: false,
    // The newest version both sides know.
    handleProtocols: (protocols) => REMOTE_SUBPROTOCOLS.find((p) => protocols.has(p)) ?? false,
  });
  const open = new Set<SessionHandle>();
  let maintenance = options.maintenance === true;

  const { publicUrl } = options;
  let proxyNamed = false;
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
    unnamedProxy(address) {
      if (proxyNamed) return;
      proxyNamed = true;
      warn(
        `a connection from ${address} brought X-Forwarded-For, and trustedProxies does not name that address: if it is your proxy, add it, or all who come through it count as one reader`,
      );
    },
  };

  const remote: Remote = {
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
      promisedMemoryMiB: admission.promised.memoryMiB,
      promisedPids: admission.promised.pids,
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
      await Promise.all(rest.map((s) => s.shutdown(CloseCodes.draining, "draining", 30)));
      return rest.length === 0;
    },
    async close() {
      maintenance = true;
      await Promise.all([...open].map((s) => s.shutdown(CloseCodes.goingAway, "")));
      wss.close();
    },
  };
  return { remote, fit };
}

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
