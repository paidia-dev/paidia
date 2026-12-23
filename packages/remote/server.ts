// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The supervisor: the wire of docs/protocol.md §8 on Node. One WebSocket is
 * one worker. A hello names a package build and a worker; the supervisor
 * admits it (the queue and the caps, ./admission.ts), starts one process in a
 * sandbox (./sandbox.ts), sends the welcome, and then relays text frames to
 * the process's stdin and its stdout back, as JSON-RPC with LSP framing. It
 * parses no JSON-RPC, runs no package code and keeps no message of the page; its log line holds
 * the close reason and up to 4 KiB of what the process wrote to stderr (`LogEvent`).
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
import { CloseCodes, type Info, MIN_SECRET_BYTES, REMOTE_SUBPROTOCOLS } from "../protocol/index.ts";
import { Admission, type AdmissionLimits } from "./admission.ts";
import { isLoopbackHost, trustedList } from "./address.ts";
import { memoryBudget, tasksBudget } from "./cgroup.ts";
import { loadEngines } from "./engines.ts";
import { type LimitSettings, readSettings, withSettings } from "./limits.ts";
import type { JailLimits, Sandbox } from "./sandbox.ts";
import { headerOf, type SessionHandle, sessionClass } from "./session.ts";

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

/** What the supervisor enforces, and the caps an engine's own request is held to. */
export interface RemoteLimits extends AdmissionLimits {
  /** A frame from the page, in bytes. */
  up: number;
  /** A frame to the page, in bytes. */
  down: number;
  /** The hello's deadline after the handshake. */
  helloMs: number;
  /** No frame either way for this long, or a jail's `idleSeconds` if shorter, ends a session (4507 `idle`). */
  idleMs: number;
  /** A session's wall clock (4507 `time`). */
  sessionMs: number;
  pingMs: number;
  /** Frames a second from the page. */
  framesPerSecond: number;
  /** Output bytes buffered for a slow page before the process is made to wait. */
  backlogBytes: number;
  /** Output a second, sustained for `outputSeconds` in a row, ends a session (4507 `output`). */
  outputPerSecond: number;
  outputSeconds: number;
  /** More than this in any one second ends a session at once (4507 `output`). */
  outputBurstBytes: number;
  /** How often a jail's CPU is read for the budget and the busy limit. */
  monitorMs: number;
  /** The most an engine may ask of a jail. */
  caps: JailLimits;
  /** What a jail gets when its engine asks for nothing. */
  defaults: JailLimits;
  /**
   * The least a jail gets, whatever the page or the engine asks (D93): a floor
   * keeps a page from starving the engine it runs. Each is at most its cap.
   */
  floors: Partial<JailLimits>;
  /** What a refusal in maintenance tells the page to wait, in seconds. */
  maintenanceRetrySeconds: number;
}

const MiB = 1024 * 1024;

export function defaultLimits(cpus: number, memoryBytes: number): RemoteLimits {
  const defaults: JailLimits = {
    memoryMiB: 512,
    cpuSeconds: 300,
    wallSeconds: 1800,
    idleSeconds: 600,
    busyMs: 60_000,
    pids: 128,
  };
  return {
    jails: Math.max(1, Math.min(2 * cpus, Math.floor(memoryBytes / (512 * MiB)))),
    perClient: 8,
    perMinute: 30,
    queueMax: 16,
    queueMs: 20_000,
    preauthPerAddress: 8,
    preauthTotal: 256,
    up: 1 * MiB,
    down: 4 * MiB,
    helloMs: 5000,
    idleMs: defaults.idleSeconds * 1000,
    sessionMs: defaults.wallSeconds * 1000,
    pingMs: 25_000,
    framesPerSecond: 100,
    backlogBytes: 256 * 1024,
    outputPerSecond: 1 * MiB,
    outputSeconds: 5,
    outputBurstBytes: 32 * MiB,
    monitorMs: 250,
    caps: {
      memoryMiB: 4096,
      cpuSeconds: 3600,
      wallSeconds: 7200,
      idleSeconds: 3600,
      busyMs: 600_000,
      // As the default: every jail may reach its cap, and the service's TasksMax= holds them all.
      pids: 128,
    },
    defaults,
    floors: {},
    maintenanceRetrySeconds: 30,
  };
}

/**
 * Fails, naming the limit, when a floor could never be met: above its cap, or a jail's wall clock
 * or idle time above the remote's `sessionMs` or `idleMs`, which end a session first (the welcome
 * takes the shorter). The schema (./limits.ts) has checked each value before.
 */
export function checkFloors(
  limits: Pick<RemoteLimits, "caps" | "floors" | "sessionMs" | "idleMs">,
): void {
  for (const [key, floor] of Object.entries(limits.floors) as [keyof JailLimits, number][]) {
    const cap = limits.caps[key];
    if (floor > cap)
      throw new Error(
        `limits.floors.${key} (${floor}) is above its cap limits.caps.${key} (${cap})`,
      );
  }
  for (const [key, field] of [
    ["wallSeconds", "sessionMs"],
    ["idleSeconds", "idleMs"],
  ] as const) {
    const floor = limits.floors[key];
    if (floor !== undefined && floor * 1000 > limits[field])
      throw new Error(
        `limits.floors.${key} (${floor} s) is above limits.${field} (${limits[field]} ms)`,
      );
  }
}

/** The tasks the supervisor keeps beside its jails: its own threads, and the shells that start jails. */
export const SUPERVISOR_TASKS = 64;

/** How many jails of `pids` tasks each fit `tasks` (`tasksBudget`, ./cgroup.ts) beside the supervisor. */
export const jailsWithin = (pids: number, tasks: number): number =>
  Math.floor((tasks - SUPERVISOR_TASKS) / pids);

/**
 * Fails, naming the limits, when `jails` jails at `caps.pids` each and the supervisor's own tasks
 * are more than `tasks`, the service's `pids.max` (`TasksMax=`): the service's limit would then
 * fail a jail's process before the jail's own does.
 */
export function checkTasks(limits: Pick<RemoteLimits, "jails" | "caps">, tasks: number): void {
  if (limits.jails > jailsWithin(limits.caps.pids, tasks))
    throw new Error(
      `limits.jails (${limits.jails}) times limits.caps.pids (${limits.caps.pids}), and the supervisor's ${SUPERVISOR_TASKS}, are more than the service's pids.max (${tasks}): raise TasksMax=, or lower one of them`,
    );
}

/**
 * One line per session: never an address, a ticket, a session id or a message of the page. It does
 * hold the close reason (a word of the fixed list, or the page's own, cut to 64 characters when the
 * page closed first) and what the process wrote to stderr, up to 4 KiB, which can quote a
 * reader's program.
 */
export interface LogEvent {
  package: string;
  build: string;
  worker: string;
  ms: number;
  cpuMs: number;
  peakMemoryBytes: number;
  bytesUp: number;
  bytesDown: number;
  /** The close code sent or received. */
  code: number;
  /** A word of the fixed list; the page's own reason, cut to 64 characters, if it closed first. */
  reason: string;
  /** What the process wrote to stderr, up to 4 KiB: the operator's log. */
  stderr: string;
}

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
  /** `required` makes the supervisor refuse a hello without a ticket. */
  tickets?: { secret: Uint8Array; required: boolean };
  /** The remote's own URL (`wss://run.example.org/`), the ticket's `aud`; needed with `tickets`. */
  audience?: string | (() => string);
  /** CIDR ranges of the proxies whose `X-Forwarded-For` is believed. */
  trustedProxies?: string[];
  /** Where the source is, for the welcome and `info`; default this repository; `false` for none. */
  source?: string | false;
  /** The path the remote answers on (default `/`). */
  path?: string;
  /** Start in maintenance: new hellos are refused with 4503 `maintenance` (D93). */
  maintenance?: boolean;
  /** Where the start's notices go (default `console.warn`): an engine whose sessions every one is refused. */
  warn?: (message: string) => void;
  log?: (event: LogEvent) => void;
}

export interface Remote {
  /** Takes a WebSocket upgrade for this remote's path; false if the request is not for it. */
  handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): boolean;
  /** Answers `GET <path>info`; undefined for any other request. */
  handle(request: Request): Promise<Response | undefined>;
  /** Sessions open now. */
  sessions(): number;
  /** Whether new sessions are refused (maintenance, D93). */
  maintenance(): boolean;
  /**
   * Turns maintenance on or off at run time: while on, a new connection is closed
   * 4503 `maintenance; retry=<s>` and `GET info` says so; running sessions finish.
   */
  setMaintenance(on: boolean): void;
  /**
   * Maintenance on, then waits up to `graceMs` for the sessions to end and closes the
   * rest with 4512: the end of a deploy or a shutdown. It stays in maintenance.
   */
  drain(graceMs?: number): Promise<void>;
  /** Ends every session at once and stops. */
  close(): Promise<void>;
}

const abort = (socket: Duplex, status: string) => {
  socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
};

export async function serveEngines(options: RemoteOptions): Promise<Remote> {
  if (options.origins.includes("*")) throw new Error('origins: "*" is refused; list each origin');
  for (const origin of options.origins) {
    let canonical: string | undefined;
    try {
      canonical = new URL(origin).origin;
    } catch {
      // reported below
    }
    if (canonical !== origin)
      throw new Error(`origins: ${JSON.stringify(origin)} is not an origin`);
  }
  const { sandbox, tickets } = options;
  if (sandbox.unsafe && !tickets?.required)
    throw new Error(`the ${sandbox.name} sandbox needs a ticket secret (tickets.required)`);
  if (sandbox.unsafe && options.trustedProxies?.length)
    throw new Error(
      `the ${sandbox.name} sandbox takes no trustedProxies: it listens on loopback only`,
    );
  if (tickets && tickets.secret.byteLength < MIN_SECRET_BYTES)
    throw new Error(`tickets.secret is shorter than ${MIN_SECRET_BYTES} bytes`);
  if (tickets && options.audience === undefined)
    throw new Error("tickets need audience: the remote's own URL");
  await sandbox.prepare?.();
  const settings = readSettings(options.limits ?? {}, "limits");
  const limits = withSettings(
    defaultLimits(availableParallelism(), await memoryBudget()),
    settings,
  );
  checkFloors(limits);
  // A sandbox that contains nothing limits no jail's tasks.
  const tasks = sandbox.unsafe ? Infinity : await tasksBudget();
  // Jails are admitted so that their default memory, and their tasks at the cap, fit the service's.
  if (settings.jails === undefined)
    limits.jails = Math.max(
      1,
      Math.min(
        2 * availableParallelism(),
        Math.floor((await memoryBudget()) / (limits.defaults.memoryMiB * MiB)),
        jailsWithin(limits.caps.pids, tasks),
      ),
    );
  checkTasks(limits, tasks);
  const engines = await loadEngines(
    options.engines,
    options.mounts ? { mounts: options.mounts } : {},
  );
  const warn = options.warn ?? ((message: string) => console.warn(message));
  for (const [name, engine] of engines)
    for (const [worker, entry] of Object.entries(engine.spec.workers))
      if ((entry.limits?.pids ?? 0) > limits.caps.pids)
        warn(
          `engine ${name}: worker ${worker} needs ${entry.limits?.pids} processes, above limits.caps.pids (${limits.caps.pids}): its sessions are refused (4507 processes)`,
        );
  const trusted = options.trustedProxies ? trustedList(options.trustedProxies) : undefined;
  const source = options.source === false ? undefined : (options.source ?? SOURCE);
  const path = options.path ?? "/";
  // The running jails' memory sums to what the default jail's takes at `jails` places.
  const admission = new Admission(limits, limits.jails * limits.defaults.memoryMiB);
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: limits.up,
    perMessageDeflate: false,
    // The newest version both sides know.
    handleProtocols: (protocols) => REMOTE_SUBPROTOCOLS.find((p) => protocols.has(p)) ?? false,
  });
  const open = new Set<SessionHandle>();
  let maintenance = options.maintenance === true;

  const audience = () =>
    typeof options.audience === "function" ? options.audience() : (options.audience as string);

  const Session = sessionClass({
    options,
    limits,
    sandbox,
    tickets,
    engines,
    trusted,
    source,
    admission,
    audience,
    open,
    maintenance: () => maintenance,
  });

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
        new Session(ws, request);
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
    sessions: () => open.size,
    maintenance: () => maintenance,
    setMaintenance(on) {
      maintenance = on;
    },
    async drain(graceMs = 30_000) {
      maintenance = true;
      const deadline = Date.now() + graceMs;
      while (open.size > 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
      const rest = [...open];
      for (const s of rest) s.shutdown(CloseCodes.draining, "draining", 30);
      await Promise.all(rest.map((s) => s.finished()));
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

/** The path of a request target in origin form; undefined for any other form or one that does not parse. */
export function requestPath(target: string | undefined): string | undefined {
  if (target === undefined || !target.startsWith("/") || target.startsWith("//")) return undefined;
  try {
    return new URL(target, "http://placeholder").pathname;
  } catch {
    return undefined;
  }
}
