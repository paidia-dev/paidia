/**
 * The kernel's one JSON-RPC peer (docs/plan.md D133): it sends the methods the page has for a
 * worker and serves those a worker has for the page, each by its row (`protocol/methods.ts`).
 *
 * - **By row.** A row is known by identity; another object of the same shape is a `TypeError`. The
 *   facts of a message that comes in are read from the table, never from the message.
 * - **Checked before handled.** A handler sees a message once the method is one a worker may send,
 *   the feature it needs was named, the request it belongs to runs and its parameters fit. A caller
 *   gets an answer that fits its row, or a `Deferred`.
 * - **Objects.** Messages come parsed and leave as objects. The strings are the router's. Of a
 *   message, its parameters and an answer only their own keys count.
 *
 * What a worker is answered, and what becomes of a notification with the same fault:
 *
 * | Fault | Request | Notification |
 * |---|---|---|
 * | no such method of a worker's, a feature nobody named, no handler | `MethodNotFound` | dropped |
 * | the worker does not serve the method's role | `MethodNotFound` | dropped |
 * | the worker has not answered `initialize` | `InvalidRequest` | dropped |
 * | the request it belongs to does not run, or was cancelled; too many wait (`pending`) | `InvalidRequest` | dropped |
 * | its parameters do not fit | `InvalidParams` | reported, dropped |
 * | the handler failed, or its answer does not fit | `InternalError` | reported to the console |
 * | more than `perSecond` | | reported once; the newest kept, or with `heldBytes` all of them, handed on together the next second |
 * | more than `heldBytes` waiting, or than `runItems`, `runLines` or `runLength` in all | | the run it belongs to is cancelled, its output cut there, and fails (`output-too-long`) once its worker ended it, within `STOP_MS`, as after Stop (D186). One that sends more of it counts as stuck at once. What a cancelled run sends counts too |
 */
import {
  type Deferred,
  ErrorCodes,
  failure,
  formatIssues,
  type Id,
  type Issue,
  isNotification,
  isRequest,
  isResponse,
  linesIn,
  type Message,
  METHOD,
  type Method,
  notification,
  PlaygroundError,
  type RequestMessage,
  type ResponseMessage,
  type Result,
  type Role,
  request,
  type Schema,
  success,
  validate,
} from "../protocol/index.ts";
import { own } from "../protocol/freeze.ts";
import { deferred } from "../protocol/methods.ts";
import {
  byName,
  type Disposer,
  type MethodHandler,
  hostFeaturesOf,
  type Owner,
  ownRow,
  RpcError,
  SUPERSEDED,
  type Serving,
  serve,
  Timeout,
} from "./engine/rows.ts";

// The peer's words are a module of their own, which the page has before the peer loads (D141).
export {
  type Disposer,
  type MethodHandler,
  type Owner,
  RpcError,
  serve,
  Timeout,
} from "./engine/rows.ts";

/** What a request may say beside its parameters. */
export interface Sending {
  /**
   * Aborting it sends `$/cancelRequest`. Nothing the worker says about the request is handed on
   * then, and the call rejects with an `AbortError`: a run's at once, any other once the worker
   * answers or its limit is over. A run's worker has `STOP_MS` at most to end it, and to end each run
   * of the same output that was given up before; with the reason `SUPERSEDED` it has the rest of the
   * limit (D180).
   */
  readonly signal?: AbortSignal | undefined;
  /**
   * For a run: while it waits its turn, a stopped run before it has `GRACE_MS` from its stop, or what is left of
   * `STOP_MS` from its own turn if that is more (D180). For one that is sent again if the workers restart meanwhile.
   */
  readonly hastens?: boolean | undefined;
  /** How long the worker may take, in ms; by default the row's own limit. */
  readonly timeoutMs?: number | undefined;
  /** Handlers for what the worker sends about this request, before those `serve()` set. */
  readonly during?: readonly Serving[] | undefined;
  /** Sees each notification about this request before its handlers, and gives what they get. */
  readonly notified?: ((row: Method, params: unknown) => unknown) | undefined;
  /** Sees each notification that the page sends about this request (`Method.during`), before it goes. */
  readonly telling?: ((row: Method, params: unknown) => void) | undefined;
  /** Told how long the worker had the request, in ms, once it answered: `CallOptions.took` (D191). */
  readonly took?: ((ms: number) => void) | undefined;
  /** Asked at the limit how much longer the worker has, in ms, before it is over. */
  readonly longer?: (() => number) | undefined;
  /** Who asks: for a message about this request, only their handlers and the engine's count. */
  readonly owner?: Owner | undefined;
  /**
   * The worker did not answer the cancel within `GRACE_MS` of the limit, or in the time that a run
   * has which was cancelled or printed too much, or it went on printing past the bound: `why` the
   * request failed. `stopped`: it was ended on purpose; `loud`: the worker said something of it
   * after its cancel. Without this the request fails at the limit.
   */
  readonly stuck?:
    | ((why: Error, how: { readonly stopped: boolean; readonly loud: boolean }) => void)
    | undefined;
}

/** The worker a message came from: what it may send depends on both. */
export interface Speaker {
  /** The worker's id in the manifest: a fault in what it said is that worker's. */
  readonly id?: string;
  readonly serves: readonly Role[];
  /** Its answer to `initialize` came and fits. Before it, a worker sends the page nothing else. */
  readonly initialized: boolean;
}

/** A request on its way. */
export interface Sent<R> {
  readonly id: Id;
  readonly result: Promise<R>;
  /** Its limit starts again. */
  restart(): void;
  /**
   * Whether its limit stands still, however long: the page wants nothing of it now (D203). It goes on
   * once the page gives the request up, for its worker's time to end it.
   */
  still(on: boolean): void;
  /** For a run: something came for it, or for one sent after it, so the worker took it up (D180). */
  readonly taken: boolean;
}

export interface PeerOptions {
  send(message: Message): void;
  /** The features each side named at `initialize` (D84). */
  negotiated(): { readonly host: readonly string[]; readonly worker: readonly string[] };
  /** Told what a worker said that could not be used, and which worker said it if it is known. */
  malformed(reason: string, from?: Speaker): void;
  /** The methods there are. */
  table?: Readonly<Record<string, Method>>;
}

/** How long a worker has to answer a cancel before it counts as stuck. */
export const GRACE_MS = 250;

/**
 * How long a worker has to end a run that was stopped or printed too much, from its turn on, before
 * it counts as stuck (D180, D186). A stopped one has less while a run waits behind it (`Sending.hastens`).
 */
export const STOP_MS = 1000;

/** What `read` makes of a worker's value. One it cannot follow (nested too deep) does not fit. */
function safely<T>(read: () => Result<T>): Result<T> {
  try {
    return read();
  } catch (error) {
    return { ok: false, issues: [{ path: "", message: `cannot be checked: ${String(error)}` }] };
  }
}

/** `value` as `schema` takes it. */
export const judge = <T>(schema: Schema<T>, value: unknown): Result<T> =>
  safely(() => validate(schema, value));

/** The first issues as text, short however much a worker sent. */
const told = (issues: readonly Issue[]): string =>
  formatIssues(
    issues
      .slice(0, 5)
      .map(({ path, message }) => ({ path: path.slice(0, 200), message: message.slice(0, 200) })),
  );

/** The length in bytes of a value a worker sent, as JSON; none for one nested too deep to serialize. */
function measured(value: unknown): number | undefined {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length;
  } catch {
    return undefined;
  }
}

/** The start of a value a worker sent, as text. */
function shown(value: unknown): string {
  try {
    return String(JSON.stringify(value)).slice(0, 100);
  } catch {
    return "a value nested too deep to show";
  }
}

/** What is wrong with a worker's answer. */
export const misfit = (row: Method, value: unknown, issues: readonly Issue[]): string =>
  `${row.name}: the worker answered with ${shown(value)}: ${told(issues)}`;

const aborted = () => new DOMException("cancelled", "AbortError");

/** A timer this late says that the page stood still: longer than the browser's own "long task". */
const LATE_MS = 100;
/** How long a page that stood still listens before a limit is over. */
const HEAR_MS = 1000;

/**
 * A limit that begins once, can start again, and stands still while something waits: for the reader
 * (`hold`, `still`), or, as `waits` says, for a file of the worker's (D189).
 */
export class Clock {
  #ms: number | undefined;
  readonly #up: () => void;
  readonly #waits: () => boolean;
  readonly #hastened: () => boolean;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #begun = false;
  #left: number;
  /** How much of what is left it does not have while it is hastened. */
  #spare = 0;
  /** When it last went on; undefined while it stands still. */
  #since: number | undefined;
  #hurried = false;
  /** How many reasons it has to stand still, and since when it has any. */
  #halts = 0;
  #halted = 0;
  #over = false;
  /** How long holds may still stop it, all together: the first hold's `ms`, spent as they stand. */
  #budget: number | undefined;
  #holds = 0;
  #held = 0;
  #still = false;
  /** When it first began, later by all it stood still since. */
  #from: number | undefined;
  /** It came up late since it last began again, and had `HEAR_MS` more. */
  #listened = false;

  constructor(
    ms: number | undefined,
    up: () => void,
    waits: () => boolean,
    hastened: () => boolean = () => false,
  ) {
    this.#ms = ms;
    this.#waits = waits;
    this.#hastened = hastened;
    this.#left = ms ?? Infinity;
    this.#up = up;
  }

  /** Whether it stands still for the reader. */
  get held(): boolean {
    return this.#halts > 0;
  }

  /** How long it has gone, without what it stood still; undefined before it began. */
  get went(): number | undefined {
    if (this.#from === undefined) return undefined;
    return (this.held ? this.#halted : performance.now()) - this.#from;
  }

  begin(): void {
    if (this.#begun) return;
    this.#begun = true;
    this.#from ??= performance.now();
    this.look();
  }

  restart(): void {
    this.#begun = true;
    this.#listened = false;
    this.#since = undefined;
    this.#left = this.#ms ?? Infinity;
    this.look();
  }

  /** What is left waits for the next `begin()`. */
  pause(): void {
    this.#begun = false;
    this.look();
  }

  /**
   * At most `ms` are left, from now on or from its beginning, and it waits for no file any more. While it is
   * `hastened`, `least` of them.
   */
  cap(ms: number, least = ms): void {
    this.#hurried = true;
    this.#stand();
    this.#left = Math.min(this.#left, ms);
    this.#spare = Math.max(this.#spare, this.#left - least);
    this.#ms = Math.min(this.#ms ?? ms, ms);
    this.look();
  }

  /** It was over, and goes on for `ms` more. */
  last(ms: number): void {
    this.#over = false;
    this.#since = undefined;
    this.#left = ms;
    this.look();
  }

  /** Goes on or stands still, as things are now. */
  look(): void {
    this.#stand();
    if (this.#ms === undefined || !this.#begun || this.#over || this.held) return;
    if (!this.#hurried && this.#waits()) return;
    this.#since = performance.now();
    // One whose time passed while the page stood still is late, hastened or not (`#ring`).
    const soonest = Math.min(0, this.#left);
    const wait = this.#hastened() ? Math.max(soonest, this.#left - this.#spare) : this.#left;
    const due = this.#since + wait;
    this.#timer = setTimeout(() => this.#ring(due), wait);
  }

  /**
   * It is up. A page that stood still (a long script, a computer that slept) gets to its timers before
   * it hears what the worker said meanwhile, so it listens first, once.
   */
  #ring(due: number): void {
    if (this.#listened || performance.now() - due < LATE_MS) {
      this.#over = true;
      this.#up();
      return;
    }
    this.last(HEAR_MS);
    this.#listened = true;
  }

  /** Stands still, with what is left. */
  #stand(): void {
    clearTimeout(this.#timer);
    if (this.#since !== undefined) this.#left -= performance.now() - this.#since;
    this.#since = undefined;
  }

  /** One reason more to stand still, or one less. */
  #halt(by: 1 | -1): void {
    const now = performance.now();
    if (!this.held) this.#halted = now;
    this.#halts += by;
    if (!this.held && this.#from !== undefined) this.#from += now - this.#halted;
    this.look();
  }

  /** Stands still while `on`, however long. */
  still(on: boolean): void {
    if (on === this.#still) return;
    this.#still = on;
    this.#halt(on ? 1 : -1);
  }

  /**
   * Stands still until the function it returns is called, for at most `ms` in all its holds: a
   * request asked again holds only what is left (D145).
   */
  hold(ms: number): Disposer {
    const now = performance.now();
    this.#budget ??= ms;
    const room = this.#budget - (this.#holds > 0 ? now - this.#held : 0);
    if (room <= 0) return () => {};
    if (this.#holds++ === 0) this.#held = now;
    this.#halt(1);
    let held = true;
    const go = () => {
      clearTimeout(most);
      if (!held) return;
      held = false;
      if (--this.#holds === 0)
        this.#budget = (this.#budget ?? 0) - (performance.now() - this.#held);
      this.#halt(-1);
    };
    const most = setTimeout(go, room);
    return go;
  }

  stop(): void {
    this.#over = true;
    this.#stand();
  }
}

/** What a rate keeps of the messages past it, for a row that loses none (`heldBytes`). */
interface Keep {
  /** The most bytes of JSON that may wait. */
  readonly bytes: number;
  /** The parameters of the messages that waited, as one message's. */
  merge(held: readonly unknown[]): unknown;
  /** More would wait than `bytes`: nothing more is taken. `from` said the message cut. */
  cut(from?: Speaker): void;
}

/**
 * A rate: of more than `most` in a second, the rest wait for the next second. Then only the newest
 * goes, as a newer message says all an older one did; with `keep`, all of them go, merged into one.
 */
class Pace {
  readonly #most: number;
  readonly #over: (from?: Speaker) => void;
  readonly #keep: Keep | undefined;
  #since = -Infinity;
  #count = 0;
  /** What waits for the next second, and how it is handed on; none waits without `hand`. */
  #held: unknown[] = [];
  #bytes = 0;
  #hand: ((params: unknown) => void) | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #cut = false;

  constructor(most: number, over: (from?: Speaker) => void, keep?: Keep) {
    this.#most = most;
    this.#over = over;
    this.#keep = keep;
  }

  /** One message's parameters, which `from` said. */
  take(params: unknown, hand: (params: unknown) => void, from?: Speaker): void {
    if (this.#cut) return;
    const now = performance.now();
    if (!this.#hand && now - this.#since >= 1000) this.#begin(now, 0);
    if (!this.#hand && this.#count < this.#most) {
      this.#count++;
      hand(params);
      return;
    }
    if (!this.#keep) {
      this.#wait(now, hand, from);
      this.#held = [params];
      return;
    }
    const bytes = measured(params);
    // What cannot be measured (nested too deep to serialize) does not fit (D133).
    if (bytes === undefined || this.#bytes + bytes > this.#keep.bytes) {
      this.#cut = true;
      this.#keep.cut(from);
      return;
    }
    this.#wait(now, hand, from);
    this.#bytes += bytes;
    this.#held.push(params);
  }

  /** Hands on what waits now. */
  flush(): void {
    clearTimeout(this.#timer);
    const hand = this.#hand;
    const held = this.#held;
    this.#hand = undefined;
    this.#held = [];
    this.#bytes = 0;
    if (hand && held.length > 0) hand(this.#keep ? this.#keep.merge(held) : held[0]);
  }

  /** The first message past the rate in this second: reported, and handed on with the next. */
  #wait(now: number, hand: (params: unknown) => void, from?: Speaker): void {
    if (!this.#hand) {
      this.#over(from);
      this.#timer = setTimeout(
        () => {
          const since = performance.now();
          this.flush();
          this.#begin(since, 1);
        },
        this.#since + 1000 - now,
      );
    }
    this.#hand = hand;
  }

  #begin(since: number, count: number): void {
    this.#since = since;
    this.#count = count;
  }
}

/** A handler that is set. */
interface Served extends Serving {
  readonly owner: Owner | undefined;
  /** Aborted when it is taken back. */
  readonly gone: AbortController;
  /** How fast messages reach it, for a row with `perSecond`. */
  readonly pace: Pace | undefined;
}

/** The parameters of messages of `row` as one: its lists judged entry by entry (`entries`) joined, in order. */
function merged(row: Method, held: readonly unknown[]): unknown {
  const first = Object(held[0]) as Record<string, unknown>;
  const joined = Object.keys(row.entries ?? {}).map((list) => [
    list,
    held.flatMap((params) => {
      const entries = Object(params) as Record<string, unknown>;
      return Object.hasOwn(entries, list) && Array.isArray(entries[list]) ? entries[list] : [];
    }),
  ]);
  return { ...first, ...Object.fromEntries(joined) };
}

/** The entries of what a worker said, in the lists `row` judges entry by entry. */
const entriesIn = (row: Method, said: unknown): unknown[] =>
  Object.keys(row.entries ?? {}).flatMap((list) => {
    const entries = own(Object(said) as Record<string, unknown>)[list];
    return Array.isArray(entries) ? entries : [];
  });

/** A request that waits for its answer. */
interface Waiting {
  /** The output it runs; none for a request that runs no program. */
  readonly runs: string | undefined;
  /** For a run: `Sent.taken`. */
  taken: boolean;
  /** For a run: something other than an answer came for it, or for one sent after it. */
  heard: boolean;
  /** It is ended on purpose: its worker has `STOP_MS` at most, and less while a run hastens it. */
  hurry(): void;
  /** For a run: it was ended so. */
  stopped: boolean;
  /** For a run: `Sending.hastens`. */
  readonly hastens: boolean;
  readonly row: Method;
  readonly owner: Owner | undefined;
  readonly during: ReadonlyMap<Method, Served>;
  /** Aborted when the page gave the request up, or it settled: nothing about it is handed on then. */
  readonly gone: AbortController;
  readonly clock: Clock;
  readonly notified: Sending["notified"];
  readonly telling: Sending["telling"];
  /** Counts what a message of `length` adds to the output; the error if that is past the bound. */
  past(row: Method, said: unknown, length: number): Error | undefined;
  /** It sent more than it may: it fails with `error` once its worker ended it, within `STOP_MS`. */
  cut(error: Error): void;
  /** The worker's answer, which `from` sent, its JSON of `length`. */
  answer(message: ResponseMessage, from?: Speaker, length?: number): void;
  fail(error: Error): void;
  /** What came of it cannot be read, so it fails with `error` now. A run's worker has `STOP_MS` to end it (D240). */
  lose(error: Error): void;
}

/** A worker's request that a handler answers. */
interface Answering {
  readonly row: Method;
  readonly of: Waiting | undefined;
  readonly stop: AbortController;
}

/** An answer whose row defers it. */
const defer = (value: unknown): Deferred =>
  Object.freeze({
    validate: <T>(schema: Schema<T>) => judge(schema, value),
    read: <O>(reader: { read(value: unknown): Result<O> }) => safely(() => reader.read(value)),
  });

export class Peer {
  readonly #options: PeerOptions;
  readonly #rows: ReadonlyMap<string, Method>;
  #next = 1;
  readonly #waiting = new Map<Id, Waiting>();
  #served: Served[] = [];
  readonly #answering = new Map<Id, Answering>();
  /** The rows that came faster than their rate, each reported once. */
  readonly #fast = new Set<Method>();
  /** The roles of each worker that waits for one of its files (D189), once for each file. */
  readonly #files = new Set<{ readonly roles: readonly Role[] }>();

  constructor(options: PeerOptions) {
    this.#options = own(options);
    this.#rows = byName(this.#options.table ?? METHOD);
  }

  /** The row itself, if it is one of the table's that `from` sends as a `kind`. */
  #own(row: Method, from: Method["from"], kind: Method["kind"] = row.kind): void {
    ownRow(this.#rows, row, from, kind);
  }

  /** Whether the feature a row needs was named. */
  #negotiated({ feature }: Method): boolean {
    return !feature || this.#options.negotiated()[feature.side].includes(feature.name);
  }

  /** The host features that some handler serves now: what `initialize` may name. */
  hostFeatures(): string[] {
    return hostFeaturesOf(this.#served.map(({ row }) => row));
  }

  /** Whether a handler for the worker's method `name` is set. */
  serves(name: string): boolean {
    return this.#served.some(({ row }) => row.name === name);
  }

  /** Sends a request. Its result is checked by the row, and its limit is the row's unless given. */
  call<P, R>(row: Method<P, R>, params: P, sending: Sending = {}): Sent<R> {
    this.#own(row as Method, "host", "request");
    const options = own(sending);
    const { signal, owner } = options;
    const gone = new AbortController();
    const during = new Map<Method, Served>();
    // Past what a row may hold back, or a run may print, the request fails with its output cut there.
    const tooLong = (why: string) =>
      new PlaygroundError("output-too-long", `${why}, so the output stops here`);
    const cut = (error: Error) => {
      // It went on past the bound: it does not hear the page.
      if (over) return stuck(error);
      over = error;
      if (!signal?.aborted) {
        // What waited past a rate came before the cut.
        for (const it of during.values()) it.pace?.flush();
        cancel();
        gone.abort();
      }
      clock.cap(STOP_MS);
    };
    const runs = row.admits === "run" ? (params as { output?: string }).output : undefined;
    let loud = false;
    /** It sent more than it may. */
    let over: Error | undefined;
    /** Why the page gave it up before its worker answered, if it did. */
    const given = () => (signal?.aborted ? aborted() : over);
    const held = ({ name, limits }: Method) =>
      tooLong(
        `${name}: more than ${limits?.heldBytes} bytes waited past ${limits?.perSecond} in a second`,
      );
    const { runItems = Infinity, runLines = Infinity, runLength = Infinity } = row.limits ?? {};
    let items = 0;
    let lines = 0;
    let length = 0;
    const past = (its: Method, said: unknown, more: number): Error | undefined => {
      const entries = entriesIn(its, said);
      items += entries.length;
      lines += linesIn(entries);
      length += more;
      loud ||= gone.signal.aborted;
      return items <= runItems && lines <= runLines && length <= runLength
        ? undefined
        : tooLong(
            `${row.name}: more than ${runItems} items, ${runLines} lines or ${runLength} characters in one run`,
          );
    };
    for (const it of options.during ?? []) {
      this.#own(it.row, "worker");
      if (!it.row.during?.includes(row.name))
        throw new TypeError(`${it.row.name} is not sent during ${row.name}`);
      if (during.has(it.row)) throw new TypeError(`${it.row.name} has two handlers in one call`);
      during.set(
        it.row,
        this.#entry(it, owner, gone, () => cut(held(it.row))),
      );
    }
    signal?.throwIfAborted();
    if (!this.#negotiated(row as Method))
      throw new RpcError(
        ErrorCodes.MethodNotFound,
        `${row.name} needs the feature ${row.feature?.name}, which the worker did not name`,
      );
    // A string, apart from the engine's numbered clients; the router gives the workers integers.
    const id = `p${this.#next++}`;
    const ms = options.timeoutMs ?? row.limits?.timeoutMs;
    const late = () => new Timeout(`${row.name} took longer than ${ms} ms`, undefined, ms);
    const cancel = () => this.#send(notification(METHOD.cancelRequest.name, { id }));
    let resolve: (value: R) => void = () => {};
    let reject: (error: Error) => void = () => {};
    const result = new Promise<R>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    let grace: ReturnType<typeof setTimeout> | undefined;
    const settle = (): boolean => {
      clock.stop();
      clearTimeout(grace);
      signal?.removeEventListener("abort", abort);
      // What waited past a rate goes before the answer, unless the page gave the request up.
      if (!gone.signal.aborted) for (const it of during.values()) it.pace?.flush();
      gone.abort();
      const waited = this.#waiting.delete(id);
      if (runs !== undefined) this.#turn();
      return waited;
    };
    const fail = (error: Error) => {
      if (settle()) reject(error);
    };
    /** The worker did not end it in time. */
    const stuck = (error: Error) => {
      fail(error);
      options.stuck?.(error, { stopped: waiting.stopped, loud });
    };
    const abort = () => {
      const { held } = clock;
      cancel();
      gone.abort();
      if (runs === undefined) return;
      // The page goes on; the worker has its time to end the run.
      reject(aborted());
      if (held) {
        // It waited for the reader, so the worker may compute a later run and hear the cancel after.
        clock.pause();
        this.#waiting.delete(id);
        this.#waiting.set(id, waiting);
        this.#turn();
      }
      if (signal?.reason === SUPERSEDED) return;
      for (const w of this.#waiting.values())
        if (w.runs === runs && w.owner === owner && w.gone.signal.aborted) w.hurry();
    };
    const up = () => {
      // The page gave it up before: the worker had its time to answer the cancel.
      const why = given();
      if (why) return stuck(why);
      const more = options.longer?.() ?? 0;
      if (more > 0) return clock.last(more);
      cancel();
      if (!options.stuck) return fail(late());
      grace = setTimeout(() => stuck(late()), GRACE_MS);
    };
    const clock = new Clock(
      ms,
      up,
      () => this.waits(row.role),
      () => this.#hastened(waiting),
    );
    const waiting: Waiting = {
      runs,
      taken: false,
      heard: false,
      stopped: false,
      hastens: options.hastens === true,
      hurry: () => {
        waiting.stopped = true;
        // One that had its turn a moment ago may be about to end, and a restart takes longer than that.
        clock.cap(STOP_MS, Math.max(GRACE_MS, STOP_MS - (clock.went ?? 0)));
      },
      row: row as Method,
      owner,
      during,
      gone,
      clock,
      notified: options.notified,
      telling: options.telling,
      past,
      cut,
      fail: (error) => fail(given() ?? error),
      lose: (error) => {
        if (runs === undefined) return fail(given() ?? error);
        over ??= error;
        if (!gone.signal.aborted) for (const it of during.values()) it.pace?.flush();
        gone.abort();
        reject(given() ?? error);
        // It may have ended the run just now: it has the second whole, whatever its limit left.
        clock.cap(STOP_MS);
        clock.last(STOP_MS);
      },
      answer: ({ result: value, error }, from, more = 0) => {
        if (error && grace) return fail(late());
        const why = given();
        if (why) return fail(why);
        if (error) return fail(new RpcError(error.code, error.message, error.data));
        const read = this.#result(row as Method, value, from);
        if (read instanceof Error) return fail(read);
        const long = past(row as Method, read.value, more);
        // It answered: nothing to stop.
        if (long) return fail(long);
        const { went } = clock;
        settle();
        if (went !== undefined) options.took?.(went);
        resolve(read.value as R);
      },
    };
    this.#waiting.set(id, waiting);
    const goes = () => {
      clock.still(false);
      if (waiting.hastens) this.#look();
    };
    gone.signal.addEventListener("abort", goes, { once: true });
    signal?.addEventListener("abort", abort, { once: true });
    try {
      this.#send(request(id, row.name, params));
    } catch (error) {
      // Parameters no JSON can hold (a site's own `args`): nothing was sent, so nothing is late.
      settle();
      throw error;
    }
    if (runs === undefined) clock.begin();
    else this.#turn();
    if (waiting.hastens) this.#look();
    return {
      id,
      result,
      restart: () => {
        if (!gone.signal.aborted) clock.restart();
      },
      still: (on) => {
        if (gone.signal.aborted) return;
        clock.still(on);
        // The worker is free while this run stands still.
        if (on && runs !== undefined) this.#turn();
      },
      get taken() {
        return waiting.taken;
      },
    };
  }

  /**
   * Begins the limit of the run whose turn it is (D180). A worker takes its runs up in the order they
   * were sent, so a run's limit counts once each run before it was answered or waits for the reader.
   */
  #turn(): void {
    for (const { runs, clock } of this.#waiting.values()) {
      if (runs === undefined) continue;
      clock.begin();
      if (!clock.held) return;
    }
  }

  /** Each limit goes on or stands still, as things are now. */
  #look(): void {
    for (const { clock } of this.#waiting.values()) clock.look();
  }

  /**
   * Whether a run waits behind the run `of` that shortens the time `of` has once it is stopped (D180). Asked
   * once `of` has its turn: each run before it is over or taken up then.
   */
  #hastened(of: Waiting): boolean {
    return [...this.#waiting.values()].some(
      (w) => w !== of && w.hastens && !w.taken && !w.gone.signal.aborted,
    );
  }

  /** Whether a run that was ended on purpose goes on (D180). */
  get stopping(): boolean {
    return [...this.#waiting.values()].some(({ stopped }) => stopped);
  }

  /** Whether a worker that answers for `role` waits for one of its files. */
  waits(role: Method["role"]): boolean {
    return [...this.#files].some(({ roles }) => role === "every" || roles.includes(role));
  }

  /**
   * A worker that answers for `roles` waits for a file that the page fetches (D189): until the
   * function it returns is called, the limits of what such a worker was asked stand still, but for
   * a run that was stopped (D180).
   */
  wait(roles: readonly Role[]): Disposer {
    const waits = { roles };
    this.#files.add(waits);
    this.#look();
    return () => {
      if (this.#files.delete(waits)) this.#look();
    };
  }

  /**
   * Something came for the run `of`: the worker took it up, and before it each run sent earlier. Its
   * `answer` begins no limit of theirs: a worker with a line of its own may answer a cancelled run
   * before their turn.
   */
  #took(of: Waiting, answer = false): void {
    if (of.runs === undefined || (answer ? of.taken : of.heard)) return;
    for (const w of this.#waiting.values()) {
      if (w.runs !== undefined) {
        w.taken = true;
        if (!answer) {
          w.heard = true;
          w.clock.begin();
        }
      }
      if (w === of) break;
    }
    // One taken up beside a stopped run hastens it no more.
    this.#look();
  }

  /**
   * Sends a notification; nothing if the side that has its feature did not name it, or if the request
   * it belongs to is over.
   */
  tell<P>(row: Method<P>, params: P): void {
    this.#own(row as Method, "host", "notification");
    if (!this.#negotiated(row as Method)) return;
    if (row.during) {
      const of = this.#waiting.get(own(Object(params) as { request: Id }).request);
      if (!of || of.gone.signal.aborted || !row.during.includes(of.row.name)) return;
      of.telling?.(row as Method, params);
    }
    this.#send(notification(row.name, params));
  }

  /** Serves a worker's method for `owner`, until it is taken back; one handler per row and owner. */
  serve<P, R>(row: Method<P, R>, handler: MethodHandler<P, R>, owner: Owner): Disposer {
    this.#own(row as Method, "worker");
    if (this.#served.some((s) => s.row === row && s.owner === owner))
      throw new TypeError(`${row.name} has a handler already`);
    const entry = this.#entry(serve(row as never, handler as never), owner);
    this.#served.push(entry);
    return () => {
      this.#served = this.#served.filter((s) => s !== entry);
      entry.gone.abort();
    };
  }

  /**
   * What the worker sent for the request `id` cannot be read (D240): who asked hears `error` at once. A run's
   * worker is stuck, as after too much output, unless an answer to it still comes within `STOP_MS`.
   */
  lose(id: Id, error: Error): void {
    this.#waiting.get(id)?.lose(error);
  }

  /**
   * The workers stopped: every request that waits fails with `error`, and no request of theirs is answered.
   * With `only`, one of them did, and these are the requests that waited for it.
   */
  stop(error: Error, only?: readonly Id[]): void {
    if (only) {
      for (const id of only) this.#waiting.get(id)?.fail(error);
      return;
    }
    this.#fast.clear();
    for (const { stop } of this.#answering.values()) stop.abort();
    this.#answering.clear();
    for (const waiting of [...this.#waiting.values()]) waiting.fail(error);
  }

  /**
   * A worker's message. False for an answer to a request this peer did not send. Without the worker
   * it came `from`, a request is refused and a notification dropped. `length` is its JSON's, which
   * counts toward what a run may print.
   */
  receive(message: Message, from?: Speaker, length = 0): boolean {
    if (isResponse(message)) {
      const waiting = message.id === null ? undefined : this.#waiting.get(message.id);
      if (waiting) this.#took(waiting, true);
      waiting?.answer(own(message), from, length);
      return waiting !== undefined;
    }
    const { method, params: said } = own(message);
    const row = this.#rows.get(method);
    if (row === METHOD.cancelRequest && isNotification(message)) {
      const params = judge(METHOD.cancelRequest.params, said);
      if (params.ok) this.#answering.get(params.value.id)?.stop.abort();
      return true;
    }
    const asks = isRequest(message) ? message : undefined;
    const refuse = (code: number, reason: string) => {
      if (asks) this.#send(failure(asks.id, code, `${method}: ${reason}`));
    };
    if (
      row?.from !== "worker" ||
      (row.kind === "request") !== (asks !== undefined) ||
      !(row.role === "every" ? from : from?.serves.includes(row.role)) ||
      !this.#negotiated(row)
    ) {
      refuse(ErrorCodes.MethodNotFound, "no method the host takes here");
      return true;
    }
    if (!from?.initialized) {
      refuse(ErrorCodes.InvalidRequest, "it comes before the answer to initialize");
      return true;
    }
    let of: Waiting | undefined;
    if (row.during) {
      const id = own(Object(said) as { request: Id }).request;
      of = this.#waiting.get(id);
      if (of) this.#took(of);
      if (!of || of.gone.signal.aborted || !row.during.includes(of.row.name)) {
        // What a cancelled run prints still counts: a loop does not hear the cancel.
        if (of && row.entries && row.during.includes(of.row.name)) {
          const over = of.past(row, said, length);
          if (over) of.cut(over);
        }
        // A worker that was cancelled may still say what it had to say: no fault.
        if (asks === undefined && typeof id !== "string" && typeof id !== "number")
          this.#options.malformed(`${row.name}: request: expected the id of a request`, from);
        refuse(ErrorCodes.InvalidRequest, "the request it belongs to does not run");
        return true;
      }
    }
    const params = this.#read(row, row.params, said, from);
    if (!params.ok) {
      const reason = told(params.issues);
      if (!asks) this.#options.malformed(`${row.name}: ${reason}`, from);
      refuse(ErrorCodes.InvalidParams, reason);
      // It was read all the same, so a run's counts (D240).
      const over = row.entries && of?.past(row, said, length);
      if (over) of?.cut(over);
      return true;
    }
    const over = row.entries && of?.past(row, params.value, length);
    if (over) {
      of?.cut(over);
      return true;
    }
    const handlers = this.#handlers(row, of, params.value);
    const [first] = handlers;
    if (!asks) {
      const given = of?.notified ? of.notified(row, params.value) : params.value;
      for (const it of handlers) this.#hand(it, of, given as never, from);
    } else if (!first) refuse(ErrorCodes.MethodNotFound, "nothing serves it");
    else if (this.#count(row, of) >= (row.limits?.pending ?? Infinity))
      refuse(ErrorCodes.InvalidRequest, "another waits for its answer");
    else void this.#answer(asks, first, of, params.value as never);
    return true;
  }

  #send(message: Message): void {
    this.#options.send(message);
  }

  #entry(
    { row, handler }: Serving,
    owner?: Owner,
    gone = new AbortController(),
    cut = (from?: Speaker) =>
      this.#options.malformed(`${row.name}: more waited than it holds; the rest dropped`, from),
  ): Served {
    const { perSecond: most, heldBytes: bytes } = row.limits ?? {};
    const over = (from?: Speaker) => {
      if (!this.#fast.has(row))
        this.#options.malformed(`${row.name}: more than ${most} in a second`, from);
      this.#fast.add(row);
    };
    const keep = bytes
      ? { bytes, merge: (held: readonly unknown[]) => merged(row, held), cut }
      : undefined;
    return { row, handler, owner, gone, pace: most ? new Pace(most, over, keep) : undefined };
  }

  /** The handlers a message goes to: the request's own, else those of the owners it concerns. */
  #handlers(row: Method, of: Waiting | undefined, params: unknown): Served[] {
    const its = of?.during.get(row);
    if (its) return [its];
    const about = row.document?.(params);
    return this.#served.filter(
      ({ row: its, owner }) =>
        its === row &&
        (owner?.uri === undefined ||
          ((about === undefined || about === owner.uri) && (!of || of.owner === owner))),
    );
  }

  /** How many requests of `row` that belong to `of` wait for their answer. */
  #count(row: Method, of: Waiting | undefined): number {
    return [...this.#answering.values()].filter((a) => a.row === row && a.of === of).length;
  }

  /** Aborts once a handler was taken back, or the request its message belongs to is over. */
  #until(it: Served, of: Waiting | undefined): AbortSignal {
    if (!of || of.gone === it.gone) return it.gone.signal;
    return AbortSignal.any([it.gone.signal, of.gone.signal]);
  }

  /** Hands a notification on, at its row's rate. A handler that fails is no fault of the next one. */
  #hand(it: Served, of: Waiting | undefined, params: never, from?: Speaker): void {
    const signal = this.#until(it, of);
    const hand = async (given: never) => {
      try {
        await it.handler(given, { signal });
      } catch (error) {
        console.error(error);
      }
    };
    if (it.pace)
      it.pace.take(
        params,
        (given) => {
          if (!signal.aborted) void hand(given as never);
        },
        from,
      );
    else void hand(params);
  }

  /** Answers a worker's request with what its handler gives, if it is still wanted and fits the row. */
  async #answer(
    { id }: RequestMessage,
    it: Served,
    of: Waiting | undefined,
    params: never,
  ): Promise<void> {
    const { row } = it;
    const stop = new AbortController();
    const entry: Answering = { row, of, stop };
    this.#answering.set(id, entry);
    const signal = AbortSignal.any([stop.signal, this.#until(it, of)]);
    const go = of && row.limits?.holdMs ? of.clock.hold(row.limits.holdMs) : undefined;
    // The worker is free while this run waits for the reader.
    if (go) this.#turn();
    if (go) signal.addEventListener("abort", go, { once: true });
    let answer: ResponseMessage;
    try {
      const value = (await it.handler(params, { signal })) ?? null;
      const { answerBytes = Infinity } = row.limits ?? {};
      const read = validate(row.result as Schema<unknown>, value);
      if (!read.ok) throw new Error(formatIssues(read.issues));
      if (new TextEncoder().encode(JSON.stringify(value)).length > answerBytes)
        throw new Error(`the answer is longer than ${answerBytes} bytes`);
      answer = success(id, value);
    } catch (error) {
      answer = failure(id, ErrorCodes.InternalError, `${row.name}: ${String(error)}`);
    }
    go?.();
    // The workers that asked are gone: the id is no longer theirs.
    if (this.#answering.get(id) !== entry) return;
    this.#answering.delete(id);
    // An answer that came too late is not sent: it may hold what the reader typed.
    this.#send(
      signal.aborted ? failure(id, ErrorCodes.RequestCancelled, `${row.name}: cancelled`) : answer,
    );
  }

  /** A value as the row takes it: an entry of its `entries` lists that does not fit is left out and reported. */
  #read<T>(row: Method, schema: Schema<T>, value: unknown, from?: Speaker): Result<T> {
    if (typeof value !== "object" || value === null || Array.isArray(value))
      return judge(schema, value);
    const read = own(value as Record<string, unknown>);
    for (const [name, entry] of Object.entries(row.entries ?? {})) {
      const list = read[name];
      if (!Array.isArray(list)) continue;
      const judged = list.map((e) => judge(entry, e));
      const at = judged.findIndex((e) => !e.ok);
      const first = judged[at];
      if (!first || first.ok) continue;
      const kept = list.filter((_, i) => judged[i]?.ok);
      this.#options.malformed(
        `${row.name}: ${list.length - kept.length} of ${name} left out, the first ${name}[${at}]: ${told(first.issues)}`,
        from,
      );
      read[name] = kept;
    }
    return judge(schema, read);
  }

  /**
   * A request's answer: what fits the row, or what is wrong with it, as `protocol`. That sentence is
   * the kernel's, so it is no `worker-failed`, whose message a reader is shown (D226).
   */
  #result(row: Method, value: unknown, from?: Speaker): { value: unknown } | Error {
    if ((row.result as Schema<unknown> | undefined) === deferred) return { value: defer(value) };
    const read = this.#read(row, row.result as Schema<unknown>, value, from);
    return read.ok ? read : new PlaygroundError("protocol", misfit(row, value, read.issues));
  }
}
