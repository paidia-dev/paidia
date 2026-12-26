// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * One session of the remote (./server.ts): a WebSocket from its handshake to its close. It reads
 * the hello, asks admission for a place, starts the jail, relays frames both ways and enforces
 * the limits that are the supervisor's. Of what the page sends it reads each message, to hold a run
 * to the manifest (./inputs.ts); what the worker sends is text it does not read. Each is done on its
 * reader's share of the thread (./admission.ts): a page that sends beyond it is ended, a worker that
 * writes beyond it waits (D221). Whatever else a connection sends is counted too, from the handshake
 * until its socket is gone (D238).
 */
import { randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { BlockList, Socket } from "node:net";
import type { Readable } from "node:stream";
import { TLSSocket } from "node:tls";
import type { RawData, WebSocket } from "ws";
import {
  type CloseWord,
  CloseCodes,
  closeReason,
  FrameDecoder,
  FramingError,
  type Hello,
  helloSchema,
  REMOTE_PROTOCOL_2,
  remoteVersion,
  type TicketResult,
  type Welcome,
  validate,
  verifyRemoteTicket,
} from "../protocol/index.ts";
import { type Admission, type Entry, type Greeting, QueueTimeout } from "./admission.ts";
import { clientAddress, clientKey, isLoopbackAddress, isTrusted, plainAddress } from "./address.ts";
import { type Bucket, bucketOf, threadTime } from "./bucket.ts";
import type { Engine } from "./engines.ts";
import { readFrame } from "./inputs.ts";
import { type Constants, jailLimits, mostPids, needOf, type RemoteLimits } from "./limits.ts";
import { type Log, type RefusedEvent, type Refusals, seconds } from "./log.ts";
import type { Jail, JailExit, JailLimits, Limit, Sandbox } from "./sandbox.ts";
import type { Tickets } from "./server.ts";

const MiB = 1024 * 1024;
const HOLD_POLL_MS = 20;
const STDERR_CAP = 4096;
const ERROR_CAP = 1024;
/** The close code of a message that comes in too many pieces, as `ws` has it for too many frames. */
const CLOSE_POLICY = 1008;
/** The close code `ws` sends for a frame it refuses, by the error's code; 1002 for every other. */
const REFUSED_FRAMES: Record<string, number> = {
  WS_ERR_UNSUPPORTED_MESSAGE_LENGTH: CloseCodes.tooBig,
  WS_ERR_UNSUPPORTED_DATA_PAYLOAD_LENGTH: CloseCodes.tooBig,
  WS_ERR_INVALID_UTF8: 1007,
  WS_ERR_TOO_MANY_BUFFERED_PARTS: CLOSE_POLICY,
};
/** Exit status of a hosted worker that has no variant this Node.js can run (`worker world`). */
const EXIT_NO_RUNTIME = 3;

/** What the remote does with a session it holds. */
export interface SessionHandle {
  /**
   * Closes the socket for a deploy or a shutdown. Resolves when the session has ended: its jail is
   * gone and its line is in the log.
   */
  shutdown(code: number, word: CloseWord | "", retrySeconds?: number): Promise<void>;
}

/** What a session reads of the remote that holds it: its settings, and the state it shares. */
export interface SessionContext {
  origins: readonly string[];
  logStderr: boolean;
  log: Log;
  refusals: Refusals;
  limits: RemoteLimits;
  constants: Constants;
  sandbox: Sandbox;
  /** Undefined where anyone may start an engine. */
  tickets: Tickets | undefined;
  engines: ReadonlyMap<string, Engine>;
  trusted: BlockList | undefined;
  source: string | undefined;
  admission: Admission;
  /** The remote's own URL, which a ticket must name, read when a hello comes. */
  publicUrl: () => string;
  /** The sessions open now: each adds itself and removes itself when it ends. */
  open: Set<SessionHandle>;
  /** Whether new sessions are refused, read when a connection comes. */
  maintenance: () => boolean;
  /** Tells the operator, once, of an address that forwards for others and is in no list. */
  unnamedProxy: (address: string) => void;
}

/** One connection, from its handshake to its close. */
export class Session implements SessionHandle {
  readonly #remote: SessionContext;
  readonly ws: WebSocket;
  /** The wire's version the handshake settled (D93). */
  readonly version: 1 | 2;
  /** When it was taken in, and when its jail was started. */
  #taken = Date.now();
  #began: number | undefined;
  #state: "hello" | "queued" | "starting" | "open" | "closed" = "hello";
  #jail: Jail | undefined;
  /** The jail as it is asked for: a session may end while it starts. */
  #spawned: Promise<Jail> | undefined;
  /** Its end, once it has begun, and whether that is over: its place may be taken a while longer. */
  #ending: Promise<void> | undefined;
  #ended = false;
  #engine: Engine | undefined;
  #worker = "";
  #entry: Entry | undefined;
  #timers: ReturnType<typeof setTimeout>[] = [];
  /** Cuts its connection, once either side has asked for the end. */
  #cut: ReturnType<typeof setTimeout> | undefined;
  #idle: ReturnType<typeof setTimeout> | undefined;
  /** How long it may go without a frame, as the welcome said. */
  #idleMs = 0;
  /** What waits for the worker, and for the page: the bytes, and `messageBytes` for each message. */
  #toWorker = 0;
  #toPage = 0;
  #pinger: ReturnType<typeof setInterval> | undefined;
  #poll: ReturnType<typeof setInterval> | undefined;
  #monitor: ReturnType<typeof setInterval> | undefined;
  #lastFrame = Date.now();
  /** What its worker may still write (`outputBurstBytes`). */
  #output: Bucket;
  #missed = 0;
  #firstMessage = false;
  #framesUp = 0;
  #bytesUp = 0;
  #bytesDown = 0;
  /** The frames it may send, of whatever kind (`framesPerSecond`). */
  #frames: Bucket;
  /** Whether the page was welcomed: until then it has its hello to send, and nothing else. */
  #welcomed = false;
  /** The pieces that came since its last whole message. */
  #pieces = 0;
  /** The bytes it may still send before its welcome, and once welcomed after its end. */
  #spare: number;
  /** The end of what the worker wrote there: a program that fails says why last. */
  #stderr = Buffer.alloc(0);
  #stderrBytes = 0;
  /** Whether it was turned away: then its end has a line of its own already. */
  #refused = false;
  /** Whether the worker ended by itself, not by the page or the remote. */
  #ownEnd = false;
  /** Why its hello could not be taken or its jail did not start: for the operator, never for the page. */
  #error: string | undefined;
  #closeCode = 1006;
  #closeReason = "";
  /** Its place until it has a session. */
  #greeting: Greeting | undefined;

  constructor(remote: SessionContext, ws: WebSocket, request: IncomingMessage) {
    this.#remote = remote;
    this.ws = ws;
    this.version = remoteVersion(ws.protocol) ?? 1;
    this.#frames = this.#fullFrames();
    this.#spare = remote.constants.helloBytes;
    const { outputPerSecondBytes, outputBurstBytes } = remote.constants;
    this.#output = bucketOf(outputPerSecondBytes, outputBurstBytes);
    remote.open.add(this);
    // Before `ws` has them: it keeps an unfinished message, and tells of whole ones alone.
    const { socket } = request;
    socket.prependListener("data", (piece: Buffer) => this.#onBytes(piece.byteLength));
    // After `ws` had them, which tells of a page's close only when the connection is gone.
    socket.on("data", () => {
      if (ws.readyState === ws.CLOSING) this.#cutLater();
    });
    // A page that has ended its half gets nothing more. Before `ws` ends ours: with both ended Node lets
    // go of the connection, and the system keeps what the page has not read.
    socket.prependListener("end", () => {
      if (this.#welcomed) ws.terminate();
    });
    // `ws` cuts by this too, where its answers to pings pile up. One that was not welcomed has a close to
    // read at most, which a reset could overtake.
    const terminate = ws.terminate.bind(ws);
    ws.terminate = () => {
      if (!this.#welcomed || reset(socket)) terminate();
    };
    ws.on("close", (code, reason) => this.#onClose(code, reason.toString("utf8")));
    ws.on("error", (error: Error & { code?: string }) => this.#onError(error.code));
    ws.on("message", (data, isBinary) => this.#onMessage(data, isBinary));
    ws.on("ping", () => this.#counted());
    ws.on("pong", () => {
      this.#missed = 0;
      this.#counted();
    });

    if (remote.maintenance()) {
      this.#refuse(CloseCodes.full, "maintenance", remote.limits.maintenanceRetrySeconds);
      return;
    }
    const peer = request.socket.remoteAddress ?? "unknown";
    if (remote.sandbox.unsafe && !isLoopbackAddress(peer)) {
      this.#refuse(CloseCodes.badOrigin, "origin");
      return;
    }
    const forwarded = headerOf(request, "x-forwarded-for");
    if (forwarded !== undefined && !(remote.trusted && isTrusted(remote.trusted, peer)))
      remote.unnamedProxy(plainAddress(peer));
    const address = clientAddress(peer, forwarded, remote.trusted);
    this.#client = clientKey(address);
    const busy = () => this.#refuse(CloseCodes.clientLimit, "busy-sockets", 5);
    this.#greeting = remote.admission.preauth(this.#client, () => {
      busy();
      // Its place is another's, so nobody waits for its answer.
      this.ws.terminate();
    });
    if (!this.#greeting) {
      busy();
      return;
    }
    const origin = headerOf(request, "origin");
    if (origin !== undefined && !remote.origins.includes(origin)) {
      this.#refuse(CloseCodes.badOrigin, "origin", undefined, { origin: origin.slice(0, 256) });
      return;
    }
    this.#timers.push(
      setTimeout(() => {
        if (this.#state === "hello") this.#refuse(CloseCodes.badHello, "late-hello");
      }, remote.constants.helloMs),
    );
  }

  #client = "";

  #isClosed(): boolean {
    return this.#state === "closed";
  }

  #fullFrames(): Bucket {
    const { framesPerSecond } = this.#remote.constants;
    return bucketOf(framesPerSecond, framesPerSecond);
  }

  /** Counts a frame. False for one too many: it ends the connection, and after its end cuts it. */
  #counted(): boolean {
    if (this.#frames.left()) {
      this.#frames.took(1);
      return true;
    }
    if (this.#isClosed()) this.ws.terminate();
    else if (this.#entry) this.#close(CloseCodes.clientLimit, "rate", 5);
    else this.#refuse(CloseCodes.clientLimit, "rate", 5);
    return false;
  }

  /**
   * A piece of what the connection sends, whatever is in it: it counts against its reader's share as
   * it comes, and so many may pass without a whole message, in however many frames. Its bytes count
   * while no message is due: before the welcome, where a page sends its hello, and after the end,
   * where it may have had a message on its way. Past that nothing more is read.
   */
  #onBytes(size: number): undefined {
    const { messagePieces, packetMs } = this.#remote.constants;
    const many = ++this.#pieces > messagePieces;
    this.#entry?.reading.took(packetMs);
    if (this.#welcomed && this.ws.readyState === this.ws.OPEN)
      return many ? this.#wrong(CLOSE_POLICY) : undefined;
    this.#spare -= size;
    if (this.#spare >= 0 && !many) return;
    if (this.#state === "hello") this.#refuse(CloseCodes.badHello, "bad-hello");
    else if (!this.#isClosed()) this.#wrong(CloseCodes.badHello);
    this.ws.terminate();
  }

  /** Ends the socket with a code and a word from the fixed list. */
  #close(code: number, word: CloseWord | "", retrySeconds?: number): undefined {
    if (this.ws.readyState === this.ws.OPEN || this.ws.readyState === this.ws.CONNECTING) {
      this.#closeCode = code;
      this.#closeReason = word === "" ? "" : closeReason(word, retrySeconds);
      this.ws.close(code, this.#closeReason);
      // What was on its way is still read, so that the page sees the code and no broken connection.
      this.#frames = this.#fullFrames();
      this.#pieces = 0;
    }
    this.#ending ??= this.#end();
  }

  /** Turns the connection away, before it was given a place: a line of its own, and a count. */
  #refuse(
    code: number,
    word: CloseWord,
    retrySeconds?: number,
    details: Pick<RefusedEvent, "origin" | "ticket" | "error"> &
      Partial<Pick<Hello, "package" | "build" | "worker">> = {},
  ): undefined {
    if (this.#isClosed()) return;
    this.#refused = true;
    if (this.#greeting) this.#greeting.heard = false;
    const line = this.#remote.refusals.add(word);
    if (line) this.#remote.log({ event: "refused", code, reason: word, ...details, ...line });
    this.#close(code, word, retrySeconds);
  }

  #send(text: string): boolean {
    if (this.ws.readyState !== this.ws.OPEN) return false;
    // Its bytes: for a text that waits Node sets aside three times its length, and keeps the text too.
    const bytes = Buffer.from(text);
    const cost = bytes.byteLength + this.#remote.constants.messageBytes;
    this.#toPage += cost;
    this.ws.send(bytes, { binary: false }, () => {
      this.#toPage -= cost;
    });
    return true;
  }

  /**
   * The remote's own program failed over a message of this session: the session ends, never the
   * process, and the log says why. The page is told the code alone: 4500 `start` before its
   * welcome, 1011 after it.
   */
  #failed(error: unknown): undefined {
    this.#error = (error instanceof Error ? error.message : String(error)).slice(0, ERROR_CAP);
    if (this.#state === "open") return this.#close(CloseCodes.internalError, "");
    if (this.#entry) return this.#close(CloseCodes.processEnded, "start");
    this.#refuse(CloseCodes.processEnded, "start", undefined, { error: this.#error });
  }

  #onMessage(data: RawData, isBinary: boolean): undefined {
    this.#pieces = 0;
    if (!this.#counted() || this.#isClosed()) return;
    if (isBinary) return this.#wrong(CloseCodes.unsupported);
    const text = Array.isArray(data)
      ? Buffer.concat(data).toString("utf8")
      : Buffer.from(data as Buffer).toString("utf8");
    if (this.#state === "hello")
      return void this.#onHello(text).catch((error: unknown) => this.#failed(error));
    try {
      this.#relay(text);
    } catch (error) {
      this.#failed(error);
    }
  }

  /** A message of the page after its hello: read, and handed to its worker or answered here. */
  #relay(text: string): undefined {
    if (this.#state !== "open" || !this.#jail || !this.#entry)
      return this.#wrong(CloseCodes.badHello);
    const now = Date.now();
    // Its reader's share of the thread is used up: this one is not read.
    if (!this.#entry.reading.left(now)) return this.#close(CloseCodes.clientLimit, "rate", 5);
    const began = threadTime();
    const read = readFrame((this.#engine as Engine).manifest, text);
    this.#entry.reading.took(threadTime() - began);
    if (!read) return this.#wrong(CloseCodes.badHello);
    this.#touch();
    if ("answer" in read) {
      if (read.answer === undefined) return;
      // The remote's own answer is not kept for a page that does not read, as its worker's output is not.
      if (this.#waitingForPage() > this.#remote.constants.backlogBytes)
        return this.#close(CloseCodes.clientLimit, "rate", 5);
      this.#send(read.answer);
      return;
    }
    const { messageBytes, workerBacklogBytes } = this.#remote.constants;
    const cost = read.pass.byteLength + messageBytes;
    // The worker does not read. What waits for it is bounded, and nothing of it may be left out. The
    // page is read all the same: its close, behind what it sent, is how a reader stops a program.
    if (this.#toWorker + cost > workerBacklogBytes)
      return this.#close(CloseCodes.clientLimit, "rate", 5);
    this.#framesUp++;
    this.#bytesUp += read.pass.byteLength;
    this.#toWorker += cost;
    this.#jail.stdin.write(read.pass, () => {
      this.#toWorker -= cost;
    });
  }

  /** What waits for the page. The socket knows first that nothing does: `ws` tells of it a tick later. */
  #waitingForPage(): number {
    return this.ws.bufferedAmount === 0 ? 0 : this.#toPage;
  }

  /**
   * `ws` refused a frame of the page and has sent the close itself, with the code alone: one over
   * the size (1009), or one that is no WebSocket frame. The log says what the page was told, and a
   * connection that had no place yet has its line like any that is turned away.
   */
  #onError(error: string | undefined): undefined {
    if (this.#isClosed() || !error?.startsWith("WS_ERR_")) return;
    this.#closeCode = REFUSED_FRAMES[error] ?? 1002;
    this.#wrong(this.#closeCode);
  }

  /** A frame that the protocol does not have here. */
  #wrong(code: number): undefined {
    if (this.#state === "open" || this.#entry) return this.#close(code, "protocol");
    this.#refuse(code, "protocol");
  }

  async #onHello(text: string): Promise<void> {
    const { tickets, engines, limits, constants, sandbox, source, admission } = this.#remote;
    this.#state = "starting";
    if (this.#greeting) this.#greeting.heard = true;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return this.#refuse(CloseCodes.badHello, "bad-hello");
    }
    const hello = validate(helloSchema, parsed);
    if (!hello.ok) {
      return this.#refuse(CloseCodes.badHello, "bad-hello");
    }
    const { ticket, package: id, build, worker } = hello.value;
    // The hello speaks the version the handshake settled; lowered limits are version 2's.
    if (hello.value.paidia !== this.version || (this.version === 1 && hello.value.limits))
      return this.#refuse(CloseCodes.badHello, "bad-hello");
    const asks = { package: id, build, worker };
    let subject: string | undefined;
    if (tickets && (ticket !== undefined || tickets.required !== false)) {
      const verdict = await this.#verify(tickets, ticket);
      if (!verdict.ok)
        return this.#refuse(CloseCodes.badTicket, "ticket", undefined, {
          ticket: verdict.reason,
          ...asks,
        });
      subject = verdict.claims.sub;
    }
    const engine = engines.get(`${id}.${build}`);
    if (!engine) return this.#refuse(CloseCodes.notFound, "unknown-build", undefined, asks);
    const spec = engine.spec.workers[worker];
    if (!spec) return this.#refuse(CloseCodes.notFound, "unknown-worker", undefined, asks);
    this.#engine = engine;
    this.#worker = worker;

    const asked = spec.limits ?? {};
    // An engine that needs more processes than the operator allows would fail in its jail.
    if ((asked.pids ?? 0) > mostPids(limits))
      return this.#refuse(CloseCodes.limit, "processes", undefined, asks);
    const jailed = jailLimits(limits, asked, hello.value.limits);
    const entry = admission.enter(
      subject === undefined ? this.#client : `sub:${subject}`,
      needOf(jailed),
    );
    if ("refused" in entry)
      return this.#refuse(
        entry.refused === "queue-full" ? CloseCodes.full : CloseCodes.clientLimit,
        entry.refused,
        entry.retrySeconds,
        asks,
      );
    this.#entry = entry;
    this.#greeting?.release();
    this.#taken = Date.now();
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
        this.#refuse(CloseCodes.full, "queue-timeout", 10, asks);
      return;
    }
    if (this.#isClosed()) return;
    this.#state = "starting";
    this.#began = Date.now();

    const spawned = sandbox.spawn(
      {
        command: spec.command.map((a) => a.replaceAll("{engine}", engine.dir)),
        env: spec.env ?? {},
        closure: spec.closure,
        engine: engine.dir,
      },
      jailed,
    );
    this.#spawned = spawned;
    let jail: Jail;
    try {
      jail = await spawned;
    } catch (error) {
      this.#error = (error instanceof Error ? error.message : String(error)).slice(0, ERROR_CAP);
      return this.#close(CloseCodes.processEnded, "start");
    }
    // It ended meanwhile, and with it the jail.
    if (this.#isClosed()) return;
    this.#jail = jail;
    this.#attach(jail, entry.relaying);
    this.#watch(jail, jailed);
    const welcome: Welcome = {
      paidia: this.version,
      session: randomBytes(16).toString("hex"),
      resumed: false,
      received: 0,
      limits: {
        upBytes: constants.upBytes,
        downBytes: constants.downBytes,
        wallSeconds: jailed.wallSeconds,
        idleSeconds: jailed.idleSeconds,
        resumeSeconds: 0,
        // What applies to the jail: version 2 says it, unless the sandbox enforces none of it.
        ...(this.version >= REMOTE_PROTOCOL_2 && !sandbox.unsafe
          ? { memoryMiB: jailed.memoryMiB, cpuSeconds: jailed.cpuSeconds }
          : {}),
      },
      features: [],
      ...(source === undefined ? {} : { source }),
    };
    this.#state = "open";
    this.#welcomed = true;
    this.#spare = constants.upBytes + constants.helloBytes;
    this.#send(JSON.stringify(welcome));
    this.#idleMs = jailed.idleSeconds * 1000;
    this.#touch();
    this.#timers.push(setTimeout(() => this.#limit("time"), jailed.wallSeconds * 1000));
  }

  /** Checks a hello's ticket: signed with the secret, or with the one before it. */
  async #verify(
    { secret, previousSecret }: Tickets,
    ticket: string | undefined,
  ): Promise<TicketResult | { ok: false; reason: "missing" }> {
    if (ticket === undefined) return { ok: false, reason: "missing" };
    const audience = this.#remote.publicUrl();
    const verdict = await verifyRemoteTicket(secret, ticket, { audience });
    return verdict.ok || verdict.reason !== "signature" || previousSecret === undefined
      ? verdict
      : verifyRemoteTicket(previousSecret, ticket, { audience });
  }

  /**
   * Reads what the worker writes, a piece at a time: while its reader's share of the thread is used
   * up, or the page has too much to read, the pipes fill and the program waits.
   */
  #attach(jail: Jail, relaying: Bucket): void {
    const { constants } = this.#remote;
    const decoder = new FrameDecoder(constants.downBytes);
    const hold = () => {
      jail.stdout.pause();
      jail.stderr.pause();
      this.#poll ??= setInterval(() => {
        if (this.#waitingForPage() > constants.backlogBytes / 2 || !relaying.left()) return;
        clearInterval(this.#poll);
        this.#poll = undefined;
        jail.stdout.resume();
        jail.stderr.resume();
      }, HOLD_POLL_MS);
    };
    const read = (stream: Readable, take: (chunk: Uint8Array) => void) =>
      stream.on("data", (chunk: Uint8Array) => {
        // The worker may still write while a closed session waits for its end.
        if (this.#isClosed()) return;
        // Another session of this reader may have used the share up since.
        if (!relaying.left()) {
          hold();
          stream.unshift(chunk);
          return;
        }
        const began = threadTime();
        try {
          take(chunk);
        } catch (error) {
          // A worker that breaks the framing, or sends over the cap, is ended.
          if (error instanceof FramingError) this.#limit("output");
          else this.#failed(error);
        }
        relaying.took(constants.pieceMs + threadTime() - began);
        if (!this.#isClosed() && this.#waitingForPage() > constants.backlogBytes) hold();
      });
    read(jail.stdout, (chunk) => this.#pass(decoder.push(chunk)));
    read(jail.stderr, (chunk) => {
      this.#stderrBytes += chunk.byteLength;
      this.#stderr = Buffer.concat([this.#stderr, chunk]).subarray(-STDERR_CAP);
    });
    jail.stdout.on("error", () => {});
    jail.stderr.on("error", () => {});
    this.#pinger = setInterval(() => {
      if (this.#missed >= 2) return void this.ws.terminate();
      this.#missed++;
      this.ws.ping();
    }, constants.pingMs);
    void jail.exited.then((exit) => this.#onExit(exit));
  }

  /** Hands the worker's messages to the page. */
  #pass(messages: string[]): undefined {
    for (const message of messages) {
      this.#firstMessage = true;
      const size = Buffer.byteLength(message);
      this.#bytesDown += size;
      this.#lastFrame = Date.now();
      this.#output.took(size);
      if (!this.#output.left()) return this.#limit("output");
      this.#touch();
      this.#send(message);
    }
  }

  /**
   * The CPU budget, and the busy limit: over half a CPU for `busySeconds` with no frame sent. Where
   * jails share too few CPUs a loop gets less than half of one, but a task of it runs or waits
   * for one at every tick: that is busy too, and ends once it used `busySeconds` of CPU time, so what
   * finishes on a quiet host is not cut on a crowded one.
   */
  #watch(jail: Jail, jailLimits: JailLimits): void {
    let previous = { at: Date.now(), cpuMs: 0 };
    /** Since when it is busy, and whether it got over half a CPU at every tick of that time. */
    let since: { at: number; cpuMs: number; most: boolean } | undefined;
    let reading = false;
    this.#monitor = setInterval(async () => {
      if (reading || this.#isClosed()) return;
      reading = true;
      try {
        const { cpuMs } = await jail.usage();
        const now = Date.now();
        if (cpuMs > jailLimits.cpuSeconds * 1000) return this.#limit("cpu");
        const used = cpuMs - previous.cpuMs;
        const most = used > 0.5 * (now - previous.at);
        // An idle jail's tasks are not read.
        const busy =
          most || ((used > 0 || since !== undefined) && (await jail.runnable?.()) === true);
        if (!busy || this.#lastFrame > previous.at) since = undefined;
        else since = { ...(since ?? previous), most: most && since?.most !== false };
        previous = { at: now, cpuMs };
        const busyMs = jailLimits.busySeconds * 1000;
        if (since && now - since.at >= busyMs && (since.most || cpuMs - since.cpuMs >= busyMs))
          this.#limit("time");
      } catch {
        // the jail is going
      } finally {
        reading = false;
      }
    }, this.#remote.constants.monitorMs);
  }

  #onExit(exit: JailExit): undefined {
    if (this.#isClosed()) return;
    this.#ownEnd = true;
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
    clearTimeout(this.#cut);
    // A connection that was turned away has its place until now: till then the remote reads it.
    this.#greeting?.release();
    // Our own close stands; a page's is logged as it sent it.
    if (this.#closeReason === "" && this.#closeCode === 1006) {
      this.#closeCode = code;
      this.#closeReason = reason.slice(0, 64);
    }
    this.#ending ??= this.#end();
    this.#leave();
  }

  /**
   * Frees its place among the jails: once the jail is gone, and, if the page was welcomed, its
   * connection too. Till then the remote holds what waits for the page, for which the place has room
   * (`SESSION_MIB`). A browser answers a close at once, and one that does not is cut (`#cutLater`).
   */
  #leave(): void {
    if (this.#ended && (!this.#welcomed || this.ws.readyState === this.ws.CLOSED))
      this.#entry?.release();
  }

  /**
   * Gives the connection `closeMs` to end, from the first that either side did for it. `ws` has a timer
   * for this, but starts none where the page ended its half, and lets the system keep what is unread.
   */
  #cutLater(): void {
    this.#cut ??= setTimeout(() => this.ws.terminate(), this.#remote.constants.closeMs);
  }

  /**
   * Ends what the session runs, in this order: its timers, its jail, its line in the log. Then its
   * place is free, or once its connection is gone. So no more jails run than there are places, and a
   * session that has finished has its line.
   */
  async #end(): Promise<void> {
    this.#state = "closed";
    if (this.ws.readyState !== this.ws.CLOSED) this.#cutLater();
    for (const t of this.#timers) clearTimeout(t);
    clearTimeout(this.#idle);
    clearInterval(this.#pinger);
    clearInterval(this.#poll);
    clearInterval(this.#monitor);
    const jail = await this.#spawned?.catch(() => undefined);
    let usage = { cpuMs: 0, memoryBytes: 0 };
    if (jail) {
      usage = await jail.usage().catch(() => usage);
      await jail.kill().catch(() => {});
    }
    if (this.#engine && this.#entry && !this.#refused) this.#log(usage);
    this.#remote.open.delete(this);
    this.#ended = true;
    this.#leave();
  }

  #log(usage: { cpuMs: number; memoryBytes: number }): void {
    const engine = this.#engine as Engine;
    const now = Date.now();
    const began = this.#began ?? now;
    // Before its first message a worker has read `initialize` at most, which holds no reader's text.
    const early = !this.#firstMessage && this.#framesUp <= 1 && this.#ownEnd;
    this.#remote.log({
      event: "session",
      package: engine.id,
      build: engine.build,
      worker: this.#worker,
      waitSeconds: seconds(began - this.#taken),
      wallSeconds: seconds(now - began),
      cpuSeconds: seconds(usage.cpuMs),
      memoryMiB: Math.ceil(usage.memoryBytes / MiB),
      upBytes: this.#bytesUp,
      downBytes: this.#bytesDown,
      code: this.#closeCode,
      reason: this.#closeReason,
      ...(this.#error === undefined ? {} : { error: this.#error }),
      stderrBytes: this.#stderrBytes,
      ...(this.#stderrBytes > 0 && (this.#remote.logStderr || early)
        ? { stderr: this.#stderr.toString("utf8") }
        : {}),
    });
  }

  /** Closes the socket for a deploy or a shutdown. */
  async shutdown(code: number, word: CloseWord | "", retrySeconds?: number): Promise<void> {
    this.#close(code, word, retrySeconds);
    await this.#ending;
  }
}

/**
 * Ends a connection with all that waits to be sent on it. After a `destroy()` Linux keeps what it has
 * taken over for about six minutes, if the other side neither reads nor ends. Node resets plain TCP
 * alone: a connection with TLS of its own is destroyed, at once, since its end may wait for as long as the other
 * side does not read. False if the reset comes in a moment.
 */
export function reset(socket: Socket): boolean {
  if (socket.destroyed) return true;
  if (socket instanceof TLSSocket) {
    socket.destroy();
    return true;
  }
  // While our own end is on its way to the system it refuses a reset, and Node loses the connection.
  if (socket.writableEnded && !socket.writableFinished && socket.writableLength === 0) {
    socket.once("finish", () => reset(socket));
    return false;
  }
  try {
    socket.resetAndDestroy();
  } catch {
    socket.destroy();
  }
  return true;
}

export const headerOf = (request: IncomingMessage, name: string): string | undefined => {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
};
