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
 * (`packages/protocol/remote.ts`); this file is the machine around them.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { type RawData, type WebSocket, WebSocketServer } from "ws";
import {
  applyLimit,
  type CloseWord,
  CloseCodes,
  closeReason,
  encodeFrame,
  FrameDecoder,
  helloSchema,
  type Info,
  MIN_SECRET_BYTES,
  REMOTE_PROTOCOL_2,
  REMOTE_SUBPROTOCOLS,
  remoteVersion,
  type Welcome,
  validate,
  verifyRemoteToken,
} from "../protocol/index.ts";
import { Admission, type AdmissionLimits, type Entry, QueueTimeout } from "./admission.ts";
import {
  clientAddress,
  clientKey,
  isLoopbackAddress,
  isLoopbackHost,
  trustedList,
} from "./address.ts";
import { memoryBudget } from "./cgroup.ts";
import { type Engine, loadEngines } from "./engines.ts";
import { type LimitSettings, readSettings, withSettings } from "./limits.ts";
import type { Jail, JailExit, JailLimits, Limit, Sandbox } from "./sandbox.ts";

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
  /** Exact origins; `*` is refused. A client that sends no Origin (not a browser) is let in. */
  origins: string[];
  sandbox: Sandbox;
  /** What the operator sets (./limits.ts); an unknown key or a number out of its range throws. */
  limits?: LimitSettings;
  /** `required` makes the supervisor refuse a hello without a ticket. */
  token?: { secret: Uint8Array; required: boolean };
  /** The remote's own URL (`wss://run.example.org/`), the ticket's `aud`; needed with `token`. */
  audience?: string | (() => string);
  /** CIDR ranges of the proxies whose `X-Forwarded-For` is believed. */
  trustedProxies?: string[];
  /** Where the source is, for the welcome and `info`; default this repository; `false` for none. */
  source?: string | false;
  /** The path the remote answers on (default `/`). */
  path?: string;
  /** Start in maintenance: new hellos are refused with 4503 `maintenance` (D93). */
  maintenance?: boolean;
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

const BACKPRESSURE_POLL_MS = 20;
const STDERR_CAP = 4096;
/** Exit status of a hosted worker that has no variant this Node.js can run (`worker world`). */
const EXIT_NO_RUNTIME = 3;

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
  const { sandbox, token } = options;
  if (sandbox.unsafe && !token?.required)
    throw new Error(`the ${sandbox.name} sandbox needs a ticket secret (token.required)`);
  if (sandbox.unsafe && options.trustedProxies?.length)
    throw new Error(
      `the ${sandbox.name} sandbox takes no trustedProxies: it listens on loopback only`,
    );
  if (token && token.secret.byteLength < MIN_SECRET_BYTES)
    throw new Error(`token.secret is shorter than ${MIN_SECRET_BYTES} bytes`);
  if (token && options.audience === undefined)
    throw new Error("token needs audience: the remote's own URL");
  const settings = readSettings(options.limits ?? {}, "limits");
  const limits = withSettings(
    defaultLimits(availableParallelism(), await memoryBudget()),
    settings,
  );
  checkFloors(limits);
  // Jails are admitted so that their default memory fits the service's.
  if (settings.jails === undefined)
    limits.jails = Math.max(
      1,
      Math.min(
        2 * availableParallelism(),
        Math.floor((await memoryBudget()) / (limits.defaults.memoryMiB * MiB)),
      ),
    );
  const engines = await loadEngines(options.engines);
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
  const open = new Set<Session>();
  let maintenance = options.maintenance === true;

  const audience = () =>
    typeof options.audience === "function" ? options.audience() : (options.audience as string);

  /** One connection, from its handshake to its close. */
  class Session {
    readonly ws: WebSocket;
    /** The wire's version the handshake settled (D93). */
    readonly version: 1 | 2;
    readonly started = Date.now();
    #state: "hello" | "queued" | "starting" | "open" | "closed" = "hello";
    #jail: Jail | undefined;
    #engine: Engine | undefined;
    #worker = "";
    #entry: Entry | undefined;
    #timers: ReturnType<typeof setTimeout>[] = [];
    #idle: ReturnType<typeof setTimeout> | undefined;
    /** How long a session may go without a frame: the remote's, then the welcome's. */
    #idleMs = limits.idleMs;
    #pinger: ReturnType<typeof setInterval> | undefined;
    #poll: ReturnType<typeof setInterval> | undefined;
    #monitor: ReturnType<typeof setInterval> | undefined;
    #lastFrame = Date.now();
    #outWindow = { start: 0, bytes: 0, over: 0 };
    #missed = 0;
    #firstMessage = false;
    #bytesUp = 0;
    #bytesDown = 0;
    #window: { start: number; count: number } = { start: 0, count: 0 };
    #stderr = "";
    #closeCode = 1006;
    #closeReason = "";
    #releasePreauth: (() => void) | undefined;

    constructor(ws: WebSocket, request: IncomingMessage) {
      this.ws = ws;
      this.version = remoteVersion(ws.protocol) ?? 1;
      open.add(this);
      ws.on("close", (code, reason) => this.#onClose(code, reason.toString("utf8")));
      ws.on("error", () => {});
      ws.on("message", (data, isBinary) => this.#onMessage(data, isBinary));
      ws.on("pong", () => {
        this.#missed = 0;
      });

      if (maintenance) {
        this.#close(CloseCodes.full, "maintenance", limits.maintenanceRetrySeconds);
        return;
      }
      const peer = request.socket.remoteAddress ?? "unknown";
      if (sandbox.unsafe && !isLoopbackAddress(peer)) {
        this.#close(CloseCodes.badOrigin, "origin");
        return;
      }
      const address = clientAddress(peer, headerOf(request, "x-forwarded-for"), trusted);
      this.#client = clientKey(address);
      this.#releasePreauth = admission.preauth(this.#client);
      if (!this.#releasePreauth) {
        this.#close(CloseCodes.clientLimit, "busy-sockets", 5);
        return;
      }
      const origin = headerOf(request, "origin");
      if (origin !== undefined && !options.origins.includes(origin)) {
        this.#close(CloseCodes.badOrigin, "origin");
        return;
      }
      this.#timers.push(
        setTimeout(() => {
          if (this.#state === "hello") this.#close(CloseCodes.badHello, "late-hello");
        }, limits.helloMs),
      );
    }

    #client = "";

    #isClosed(): boolean {
      return this.#state === "closed";
    }

    /** Ends the socket with a code and a word from the fixed list. */
    #close(code: number, word: CloseWord | "", retrySeconds?: number): undefined {
      if (this.ws.readyState === this.ws.OPEN || this.ws.readyState === this.ws.CONNECTING) {
        this.#closeCode = code;
        this.#closeReason = word === "" ? "" : closeReason(word, retrySeconds);
        this.ws.close(code, this.#closeReason);
        // A peer that never answers the close handshake is cut off.
        setTimeout(() => this.ws.terminate(), 3000).unref();
      }
      void this.#end();
    }

    #send(text: string): boolean {
      if (this.ws.readyState !== this.ws.OPEN) return false;
      this.ws.send(text);
      return true;
    }

    #onMessage(data: RawData, isBinary: boolean): undefined {
      if (this.#isClosed()) return;
      if (isBinary) return this.#close(CloseCodes.unsupported, "protocol");
      const text = Array.isArray(data)
        ? Buffer.concat(data).toString("utf8")
        : Buffer.from(data as Buffer).toString("utf8");
      if (this.#state === "hello")
        return void this.#onHello(text).catch(() => {
          // A failure of the hello's own work ends this session, never the process.
          this.#close(CloseCodes.processEnded, "start");
        });
      if (this.#state !== "open" || !this.#jail)
        return this.#close(CloseCodes.badHello, "protocol");
      // Frames a second.
      const now = Date.now();
      if (now - this.#window.start >= 1000) this.#window = { start: now, count: 0 };
      if (++this.#window.count > limits.framesPerSecond)
        return this.#close(CloseCodes.clientLimit, "rate", 5);
      this.#touch();
      const frame = encodeFrame(text);
      this.#bytesUp += frame.byteLength;
      if (this.#jail.stdin.writableLength > 4 * MiB)
        return this.#close(CloseCodes.clientLimit, "rate", 5);
      this.#jail.stdin.write(frame);
    }

    async #onHello(text: string): Promise<void> {
      this.#state = "starting";
      this.#releasePreauth?.();
      this.#releasePreauth = undefined;
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return this.#close(CloseCodes.badHello, "bad-hello");
      }
      const hello = validate(helloSchema, parsed);
      if (!hello.ok) {
        return this.#close(CloseCodes.badHello, "bad-hello");
      }
      const { token: ticket, package: id, build, worker } = hello.value;
      // The hello speaks the version the handshake settled; lowered limits are version 2's.
      if (hello.value.paidia !== this.version || (this.version === 1 && hello.value.limits))
        return this.#close(CloseCodes.badHello, "bad-hello");
      let subject: string | undefined;
      if (token && (ticket !== undefined || token.required)) {
        if (ticket === undefined) return this.#close(CloseCodes.badTicket, "ticket");
        const verdict = await verifyRemoteToken(token.secret, ticket, { audience: audience() });
        if (!verdict.ok) return this.#close(CloseCodes.badTicket, "ticket");
        subject = verdict.claims.sub;
      }
      const engine = engines.get(`${id}.${build}`);
      if (!engine) return this.#close(CloseCodes.notFound, "unknown-build");
      const spec = engine.spec.workers[worker];
      if (!spec) return this.#close(CloseCodes.notFound, "unknown-worker");
      this.#engine = engine;
      this.#worker = worker;

      // Each limit is `max(floor, min(page, engine, cap))`; the engine's value is what it
      // asked for, or the default (D93). Admission counts the memory a jail applies.
      const asked = spec.limits ?? {};
      const page: Partial<JailLimits> = hello.value.limits ?? {};
      const ask = <K extends keyof JailLimits>(key: K, requested: number | undefined) =>
        applyLimit({
          floor: limits.floors[key],
          page: page[key],
          engine: requested ?? limits.defaults[key],
          cap: limits.caps[key],
        });
      const jailLimits: JailLimits = {
        memoryMiB: ask("memoryMiB", asked.memoryMiB),
        cpuSeconds: ask("cpuSeconds", asked.cpuSeconds),
        wallSeconds: ask("wallSeconds", asked.wallSeconds),
        idleSeconds: ask("idleSeconds", asked.idleSeconds),
        busyMs: ask("busyMs", asked.busyMs),
      };

      const entry = admission.enter(
        subject === undefined ? this.#client : `sub:${subject}`,
        jailLimits.memoryMiB,
      );
      if ("refused" in entry)
        return this.#close(
          entry.refused === "queue-full" ? CloseCodes.full : CloseCodes.clientLimit,
          entry.refused,
          entry.retrySeconds,
        );
      this.#entry = entry;
      if (this.#state !== "starting") return entry.release();
      if (entry.place() > 0) {
        this.#state = "queued";
        const tell = (place: number) => {
          if (place > 0) this.#send(JSON.stringify({ paidia: this.version, queued: place }));
        };
        tell(entry.place());
        entry.onPlace(tell);
      }
      try {
        await entry.ready;
      } catch (error) {
        if (error instanceof QueueTimeout && !this.#isClosed())
          this.#close(CloseCodes.full, "queue-timeout", 10);
        return;
      }
      if (this.#isClosed()) return;
      this.#state = "starting";

      let jail: Jail;
      try {
        jail = await sandbox.spawn(
          {
            command: spec.command.map((a) => a.replaceAll("{engine}", engine.dir)),
            env: spec.env ?? {},
            closure: spec.closure,
            engine: engine.dir,
          },
          jailLimits,
        );
      } catch {
        return this.#close(CloseCodes.processEnded, "start");
      }
      this.#jail = jail;
      if (this.#isClosed()) return void jail.kill();
      this.#attach(jail);
      this.#watch(jail, jailLimits);
      const welcome: Welcome = {
        paidia: this.version,
        session: randomBytes(16).toString("hex"),
        resumed: false,
        received: 0,
        limits: {
          up: limits.up,
          down: limits.down,
          idleMs: Math.min(limits.idleMs, jailLimits.idleSeconds * 1000),
          sessionMs: Math.min(limits.sessionMs, jailLimits.wallSeconds * 1000),
          resumeMs: 0,
          // What applies to the jail: version 2 says it, unless the sandbox enforces none of it.
          ...(this.version >= REMOTE_PROTOCOL_2 && !sandbox.unsafe
            ? { memoryMiB: jailLimits.memoryMiB, cpuSeconds: jailLimits.cpuSeconds }
            : {}),
        },
        features: [],
        ...(source === undefined ? {} : { source }),
      };
      this.#state = "open";
      this.#send(JSON.stringify(welcome));
      this.#idleMs = welcome.limits.idleMs;
      this.#touch();
      this.#timers.push(setTimeout(() => this.#limit("time"), welcome.limits.sessionMs));
    }

    #attach(jail: Jail): void {
      const decoder = new FrameDecoder(limits.down);
      jail.stdout.on("data", (chunk: Uint8Array) => {
        let messages: string[];
        try {
          messages = decoder.push(chunk);
        } catch {
          // A worker that breaks the framing, or sends over the cap, is ended.
          return this.#limit("output");
        }
        for (const message of messages) {
          this.#firstMessage = true;
          const size = Buffer.byteLength(message);
          this.#bytesDown += size;
          this.#lastFrame = Date.now();
          if (this.#tooMuchOutput(size)) return this.#limit("output");
          this.#touch();
          this.#send(message);
        }
        if (this.ws.bufferedAmount > limits.backlogBytes && !this.#poll) {
          // The pipe fills and the program blocks until the page has read.
          jail.stdout.pause();
          this.#poll = setInterval(() => {
            if (this.ws.bufferedAmount <= limits.backlogBytes / 2 || this.#isClosed()) {
              clearInterval(this.#poll);
              this.#poll = undefined;
              jail.stdout.resume();
            }
          }, BACKPRESSURE_POLL_MS);
        }
      });
      jail.stderr.on("data", (chunk: Uint8Array) => {
        if (this.#stderr.length < STDERR_CAP)
          this.#stderr = (this.#stderr + Buffer.from(chunk).toString("utf8")).slice(0, STDERR_CAP);
      });
      jail.stdout.on("error", () => {});
      jail.stderr.on("error", () => {});
      this.#pinger = setInterval(() => {
        if (this.#missed >= 2) return void this.ws.terminate();
        this.#missed++;
        this.ws.ping();
      }, limits.pingMs);
      void jail.exited.then((exit) => this.#onExit(exit));
    }

    /** True once output has run over `outputPerSecond` for `outputSeconds` in a row. */
    #tooMuchOutput(size: number): boolean {
      const now = Date.now();
      const w = this.#outWindow;
      if (now - w.start >= 1000) {
        w.over = now - w.start < 2000 && w.bytes > limits.outputPerSecond ? w.over + 1 : 0;
        w.start = now;
        w.bytes = 0;
      }
      w.bytes += size;
      if (w.bytes > limits.outputBurstBytes) return true;
      return w.over >= limits.outputSeconds - 1 && w.bytes > limits.outputPerSecond;
    }

    /** The CPU budget, and the busy limit: over half a CPU for `busyMs` with no frame sent. */
    #watch(jail: Jail, jailLimits: JailLimits): void {
      let previous = { at: Date.now(), cpuMs: 0 };
      let busySince: number | undefined;
      let reading = false;
      this.#monitor = setInterval(async () => {
        if (reading || this.#isClosed()) return;
        reading = true;
        try {
          const { cpuMs } = await jail.usage();
          const now = Date.now();
          if (cpuMs > jailLimits.cpuSeconds * 1000) return this.#limit("cpu");
          const busy = cpuMs - previous.cpuMs > 0.5 * (now - previous.at);
          if (!busy || this.#lastFrame > previous.at) busySince = undefined;
          else busySince ??= previous.at;
          previous = { at: now, cpuMs };
          if (busySince !== undefined && now - busySince >= jailLimits.busyMs) this.#limit("time");
        } catch {
          // the jail is going
        } finally {
          reading = false;
        }
      }, limits.monitorMs);
    }

    #onExit(exit: JailExit): undefined {
      if (this.#isClosed()) return;
      if (exit.limit) return this.#limit(exit.limit);
      if (!this.#firstMessage && exit.code === EXIT_NO_RUNTIME)
        return this.#close(CloseCodes.notFound, "no-runtime");
      this.#close(CloseCodes.processEnded, this.#firstMessage ? "exited" : "start");
    }

    #limit(which: Limit): undefined {
      if (this.#isClosed()) return;
      this.#close(CloseCodes.limit, which);
    }

    #touch(): void {
      clearTimeout(this.#idle);
      this.#idle = setTimeout(() => this.#limit("idle"), this.#idleMs);
    }

    #onClose(code: number, reason: string): void {
      // Our own close stands; a page's is logged as it sent it.
      if (this.#closeReason === "" && this.#closeCode === 1006) {
        this.#closeCode = code;
        this.#closeReason = reason.slice(0, 64);
      }
      void this.#end();
    }

    /** Frees everything the session holds; once. */
    async #end(): Promise<void> {
      if (this.#isClosed()) return;
      this.#state = "closed";
      for (const t of this.#timers) clearTimeout(t);
      clearTimeout(this.#idle);
      clearInterval(this.#pinger);
      clearInterval(this.#poll);
      clearInterval(this.#monitor);
      this.#releasePreauth?.();
      this.#entry?.release();
      const jail = this.#jail;
      let usage = { cpuMs: 0, memoryBytes: 0 };
      if (jail) {
        usage = await jail.usage().catch(() => usage);
        await jail.kill().catch(() => {});
      }
      open.delete(this);
      if (this.#engine && options.log)
        options.log({
          package: this.#engine.id,
          build: this.#engine.build,
          worker: this.#worker,
          ms: Date.now() - this.started,
          cpuMs: usage.cpuMs,
          peakMemoryBytes: usage.memoryBytes,
          bytesUp: this.#bytesUp,
          bytesDown: this.#bytesDown,
          code: this.#closeCode,
          reason: this.#closeReason,
          stderr: this.#stderr,
        });
    }

    /** Closes the socket for a deploy or a shutdown. */
    shutdown(code: number, word: CloseWord | "", retrySeconds?: number): void {
      this.#close(code, word, retrySeconds);
    }

    async finished(): Promise<void> {
      while (!this.#isClosed()) await new Promise((r) => setTimeout(r, 10));
    }
  }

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

const headerOf = (request: IncomingMessage, name: string): string | undefined => {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
};
