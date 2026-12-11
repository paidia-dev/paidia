/**
 * A page's connection to a package's engine (docs/plan.md D111, D133): the only way code outside
 * the kernel reaches one. `open()` finds the engine (per base, scope, remote and provenance,
 * D63, D93, D105) and holds it. Page code speaks to the workers by the rows of `METHOD`
 * (`protocol/methods.ts`), with admission (`admit.ts`) inside each path that sends a document or
 * makes a worker evaluate it:
 *
 * - `admit(why)`: a run's admission alone, before anything starts (a refused run touches nothing).
 * - `start(role, why)`: starts the workers of the role (D113): `outputs` for a run or an item's
 *   action, `lsp` for the language server; a package's other workers stay unstarted until asked.
 * - `sync(message, why)`: `didOpen`, `didChange`, `didClose` of this connection's document.
 * - `initialize(params, why)`: the start of a session with the workers.
 * - `call`, `tell`, `on`: what the page asks, what it tells, what it serves.
 *
 * These members say the same for one method each, over `call` and `initialize`:
 *
 * - `lsp(params, why)`: `initialize`, and a link for the language server's queries.
 * - `produce`, `action`, `reset`, `release`: an output, an item's button, the sessions, the refs.
 * - `request`, `notify`: queries only, from a closed list (`QUERIES`, `QUERY_NOTIFICATIONS`).
 *
 * Nothing in a connection is a port, a frame or a window: those stay in closures here.
 */
import {
  type ActionParams,
  type ContextFile,
  type Deferred,
  formatIssues,
  type Infer,
  type Item,
  type Manifest,
  METHOD,
  type Method,
  type PageNotification,
  type PageRequest,
  PlaygroundError,
  type ProduceParams,
  type ProduceResult,
  type Role,
  validate,
  type WorkerMethod,
} from "../protocol/index.ts";
import { own } from "../protocol/freeze.ts";
import { unknown } from "../protocol/schema.ts";
import {
  Admission,
  admissionKey,
  admitContext,
  type By,
  contextOf,
  type Provenance,
  type Why,
} from "./admit.ts";
import type { CatalogEntry } from "./catalog.ts";
import type { Autorun } from "../sandbox/switch.ts";
import { chooseRemote, defaultBase } from "./config.ts";
import { nameHost, startReader } from "./reader.ts";
import { type Asking, type Engine, type EngineState, heard, type RunLimits } from "./engine.ts";
import { naming } from "./negotiation.ts";
import { type Disposer, type Handler, type Owner, rowOf, type Serving, Timeout } from "./peer.ts";
import { autorunGate, type Language, type Registry, registry } from "./registry.ts";

type Rows = (typeof METHOD)[keyof typeof METHOD];

/** A request `request()` sends. */
export type QueryMethod = Extract<Rows, { from: "host"; role: "lsp" }>["name"];

const queries: ReadonlyMap<string, Method> = /* @__PURE__ */ new Map(
  Object.values<Method>(METHOD)
    .filter((row) => row.role === "lsp" && row.from === "host")
    .map((row) => [row.name, row]),
);

/** The requests `request()` sends: questions about a document, none that changes or runs it. */
export const QUERIES: readonly QueryMethod[] = Object.freeze([
  ...(queries.keys() as MapIterator<QueryMethod>),
]);

/** The notifications `notify()` sends. */
export const QUERY_NOTIFICATIONS = Object.freeze([METHOD.cancelRequest.name] as const);

export type QueryNotification = (typeof QUERY_NOTIFICATIONS)[number];

/** A document's text going to the workers (LSP's text synchronisation). */
export type DocumentSync =
  | {
      method: "textDocument/didOpen";
      params: { textDocument: { uri: string; languageId: string; version: number; text: string } };
    }
  | {
      method: "textDocument/didChange";
      params: {
        textDocument: { uri: string; version: number };
        contentChanges: readonly (
          | { text: string }
          | {
              range: {
                start: { line: number; character: number };
                end: { line: number; character: number };
              };
              text: string;
            }
        )[];
      };
    }
  | { method: "textDocument/didClose"; params: { textDocument: { uri: string } } };

/** The rows of document sync, which `sync()` alone sends. */
const synced: ReadonlyMap<string, Method> = /* @__PURE__ */ new Map(
  [METHOD.didOpen, METHOD.didChange, METHOD.didClose].map((row) => [row.name, row as Method]),
);

/** A pending query: its answer, and a way to cancel it. */
export interface Query<T> {
  readonly result: Promise<T>;
  cancel(): void;
}

/**
 * The language server's queries, for a client that outlives one playground (the session's
 * connection, shared by an engine's playgrounds): it lives while the engine runs.
 */
export interface QueryLink {
  request<T = unknown>(
    method: QueryMethod,
    params?: unknown,
    options?: { timeoutMs?: number },
  ): Query<T>;
  notify(method: QueryNotification, params?: unknown): void;
  /** The server's notifications of `method`. */
  onNotification(method: string, handler: (params: unknown) => void): () => void;
  /** Answers the server's requests of `method`. */
  onRequest(method: string, handler: (params: unknown) => unknown): void;
  /** Rejects what waits and sends nothing more. */
  close(reason?: string): void;
}

export interface OpenOptions {
  /** Where the built directory is (default: `settings().base`). */
  base?: string | URL;
  /** Playgrounds share an engine only within a scope (D63). */
  scope?: string;
  /** A remote of `configure({ remotes })` by name, or `"off"` (D93); absent: the site's default remote. */
  remote?: string;
  /**
   * The composed document's provenance (D105, D115): foreign code runs in an engine of its own,
   * at the default sandbox, whatever the page's sandbox lowers.
   */
  trust?: Provenance;
  /** The document this connection syncs, by the URI the worker sees, or made from the manifest. */
  uri: string | ((manifest: Readonly<Manifest>) => string);
  /**
   * The connection this one replaces for the same document (its provenance moved it to another
   * engine): the reader's consents carry over, as they would within one connection.
   */
  follows?: Connection;
}

/** The package behind a connection: its entry in the catalogue, and what the reader downloads of it. */
export interface PackageFacts extends Readonly<CatalogEntry> {
  /** The variant the reader would get, and its size in bytes with every role's workers. */
  readonly download: Readonly<{ variant: number; runtime: string; bytes: number }>;
  /** What the reader downloads for these roles, a file two workers list counted once (D113). */
  downloadOf(roles: readonly Role[]): Readonly<{ variant: number; runtime: string; bytes: number }>;
}

/** The site's remote as a page may know it: its name in `configure({ remotes })` and its host. */
export type RemoteFacts = Readonly<{ name: string; host: string }>;

/** A page's handle on a package's engine. */
export interface Connection extends Calls, Handshake {
  readonly package: PackageFacts;
  /** The reader's admission of this document (D115). `start`, `sync`, `initialize` and `call` ask it themselves. */
  readonly admission: {
    /** A run's admission, alone: refused with `foreign-code`; the reader's press is recorded as consent. */
    admit(why: Why): void;
    /** Whether `by` is the reader's press: a trusted, recent event nothing else used; kept for this document's line. */
    reader(by: By): boolean;
    /** The reader typed in the editor, from `before` to `after`: after their first press on a foreign document the new text carries the admission. */
    carry(before: string, after: string): void;
    /** A change that is not the reader's typing: a foreign document's admission stops following its text. */
    dropCarry(): void;
  };
  /** The site's remote, and the reader's agreement to send code there (D93, D115). */
  readonly remote: {
    /** The remote this engine may use, if there is one. */
    readonly facts: RemoteFacts | undefined;
    /** The workers that would run there now. */
    readonly workers: readonly string[];
    /** Whether the code may go there now (the site's `consent: "site"`, or an agreement below). */
    readonly consented: boolean;
    /**
     * The reader pressed something that agrees to send code there: true (and the agreement kept)
     * only if `by` is their press through a registered element that names the host, connected,
     * visible and showing it when pressed; for a foreign document only through the blocking
     * question's own button, and for that text alone. Nothing else agrees.
     */
    allow(by: By): boolean;
    /**
     * Registers an element that names the remote's host: a press through it, connected, visible
     * and with the host in its text, may send without the blocking question; with `question`, it
     * is that question's button, the only agreement a foreign document takes. The function
     * returned unregisters it. Nothing without a remote.
     */
    names(element: Element, options?: { question?: boolean }): Disposer;
  };
  readonly manifest: Manifest;
  /** This connection's document. */
  readonly uri: string;
  readonly state: EngineState;
  /** Why the engine failed, when its state is `failed`; while it is ready, why the remote refused the workers that run only there. */
  readonly failure: unknown;
  readonly download: PackageFacts["download"];
  downloadOf: PackageFacts["downloadOf"];
  readonly negotiated: Readonly<{ host: readonly string[]; worker: readonly string[] }>;
  readonly remoteWorkers: readonly string[];
  /** How many playgrounds hold this engine. */
  readonly holders: number;
  /** Whether the engine runs in a registry of its own for foreign code (D105). */
  readonly foreign: boolean;
  /** Whose package it is (D109 row 9): `foreign` for a base the site did not name. */
  readonly packageProvenance: "site" | "foreign";
  /** Whether this connection's engine is the one a document of `trust` runs in (else open another, `follows` this). */
  suits(trust: Provenance): boolean;
  onState(handler: (state: EngineState) => void): () => void;
  /** The autorun switch's rules, loaded now; none when the site turned autorun off (D123). The page's `autorun` feature asks for them. */
  autorun(): Promise<Autorun | undefined>;
  admit(why: Why): void;
  /**
   * Starts the workers for a run, an item's action (the `outputs` role) or the language server
   * (the `lsp` role), or the `roles` named; a run is admitted first. Roles started earlier are
   * left running (D113).
   */
  start(
    role: "run" | "action" | "lsp",
    why: Why,
    options?: { roles?: readonly Role[] },
  ): Promise<void>;
  reader(by: By): boolean;
  carry(before: string, after: string): void;
  dropCarry(): void;
  /** Sends this connection's document to the workers; nothing once the connection is closed. */
  sync(message: DocumentSync, why: Why): void;
  /** The language server's `initialize` and `initialized`; the server's answer, and a link for its queries. */
  lsp(
    params: Record<string, unknown>,
    why: Why,
    options?: { timeoutMs?: number; roles?: readonly Role[] },
  ): Promise<{ result: unknown; link: QueryLink }>;
  produce(
    params: ProduceParams,
    why: Why,
    onItems?: (items: Item[]) => void,
    signal?: AbortSignal,
    limits?: RunLimits,
  ): Promise<ProduceResult>;
  action(
    params: ActionParams,
    why: Why,
    onItems?: (items: Item[]) => void,
    signal?: AbortSignal,
    limits?: RunLimits,
  ): Promise<ProduceResult>;
  request<T = unknown>(
    method: QueryMethod,
    params?: unknown,
    options?: { timeoutMs?: number },
  ): Query<T>;
  notify(method: QueryNotification, params?: unknown): void;
  /** A value kept for the engine until it stops; `close` ends it then. */
  shared<T>(key: string, make: () => T, close?: (value: T) => void): T;
  /** Forgets what `shared` kept under `key`, if it is still `value`. */
  unshare(key: string, value: unknown): void;
  allowRemote(by: By): boolean;
  readonly consented: boolean;
  names(element: Element, options?: { question?: boolean }): () => void;
  /** Forgets every session in the workers. */
  reset(): Promise<void>;
  /** The page no longer shows items holding these refs. */
  release(refs: readonly string[]): void;
  /** Stops the engine, unless another playground holds it. */
  stop(): void;
  /** Lets go of the engine; the connection does nothing more. */
  close(): void;
}

/** What a call may say beside its parameters. */
export interface CallOptions {
  /** Who asks, about which document: needed by a row that admits a check or a run, unread for another. */
  readonly why?: Why;
  /** Aborting it cancels the request (`$/cancelRequest`); the call rejects with an `AbortError`. */
  readonly signal?: AbortSignal;
  /**
   * How long the worker may take, in ms, before the request is cancelled and the call rejects; by
   * default the row's own limit. For a run it is the limit of each step the worker announces
   * (D57), by default the output's, and workers that do not stop are restarted.
   */
  readonly timeoutMs?: number;
  /**
   * Handlers for what the worker sends about this request. They are there before it is sent and go
   * when it settles; one row twice is a `TypeError`. They come before the handler `on()` set.
   */
  readonly during?: readonly Serving[];
}

/**
 * How page code speaks to the workers: by the rows of `METHOD` (`protocol/methods.ts`), known by
 * identity. Any other object, and a row the types below leave out, is refused with a `TypeError`.
 * So is a call about another document than the connection's own (a row's `document`).
 */
export interface Calls {
  /**
   * Sends a request; resolves with the answer once the row's schema passed it. Where the row says
   * `deferred`, that is a `Deferred`, read through its `validate()` or `read()`. A row that admits a check or
   * a run is admitted here, before anything is sent: without the reader's press or an earlier
   * admission, a foreign document is refused with `foreign-code`. One that admits nothing starts
   * no worker: the row says what it does while none runs (`idle`).
   */
  call<P, R>(row: PageRequest<P, R, "none">, params: NoInfer<P>, options?: CallOptions): Promise<R>;
  call<P, R>(
    row: PageRequest<P, R>,
    params: NoInfer<P>,
    options: CallOptions & { readonly why: Why },
  ): Promise<R>;
  /** Sends a notification; nothing while no worker of its role runs, or once the connection is closed. */
  tell<P>(row: PageNotification<P>, params: NoInfer<P>): void;
  /**
   * Serves a method the workers send, until it is taken back or the connection closes. One handler
   * per row: a second is a `TypeError`.
   *
   * - A message about a document (a row's `document`) reaches the connection of that document
   *   alone. Of the rest, a notification reaches every connection of the engine, and a request
   *   the first that serves it.
   * - A host feature is named at `initialize` only if a handler serves one of its rows then, so it
   *   is set before the first start. For a row valid `during` a request it answers where the
   *   request brought no handler of its own.
   */
  on<P, R>(row: WorkerMethod<P, R>, handler: NoInfer<Handler<P, R>>): Disposer;
}

/**
 * The start of a session with the workers, a member of a connection beside `Calls`: the one way
 * page code has `initialize` sent.
 */
export interface Handshake {
  /**
   * Admits a check, starts the workers of `roles`, sends every running worker `initialize` with
   * `params`, then `initialized`, and resolves with their answer, merged. The host features in
   * `params` are the ones something serves now, whatever the caller listed.
   */
  initialize(
    params: Readonly<Record<string, unknown>>,
    why: Why,
    options?: InitializeOptions,
  ): Promise<Infer<(typeof METHOD)["initialize"]["result"]>>;
}

export interface InitializeOptions {
  /**
   * The roles whose workers must run, by default the language server's. `["outputs"]` is what a
   * run needs: a language server that did not start is no part of it.
   */
  readonly roles?: readonly Role[];
  /** How long the workers may take to answer, in ms; by default the row's own limit. */
  readonly timeoutMs?: number;
}

/** The engine's queries, for a client that outlives one connection (`QueryLink`). */
function queryLink(engine: Engine): QueryLink {
  /** What ends each query that waits, when the link closes. */
  const waiting = new Set<(error: Error) => void>();
  /** What the link serves, by a key of each: one handler answers a request's method, the last one set. */
  const served = new Map<unknown, Disposer>();
  let closed = false;
  // Each handler is the engine's own (no document): the link hears of all of them.
  const serve = (method: string, handler: (params: unknown) => unknown, key: unknown): Disposer => {
    const row = rowOf(method);
    if (row?.from !== "worker") throw new TypeError(`${method} is not a method the workers send`);
    served.get(key)?.();
    const off = engine.serve(row, handler, {});
    served.set(key, off);
    return off;
  };
  return {
    request: <T>(method: QueryMethod, params?: unknown, options: { timeoutMs?: number } = {}) => {
      const row = queries.get(method);
      if (!row)
        throw new TypeError(`${method} is not a query: request() sends only ${QUERIES.join(", ")}`);
      const stop = new AbortController();
      const result = new Promise<T>((resolve, reject) => {
        if (closed) return reject(new Error("the connection is closed"));
        waiting.add(reject);
        engine
          .call(row as Method<unknown, Deferred>, params, { signal: stop.signal, ...options })
          .then((answer) => {
            const read = answer.validate(unknown());
            resolve((read.ok ? read.value : undefined) as T);
          }, reject)
          .finally(() => waiting.delete(reject));
      });
      return { result, cancel: () => stop.abort() };
    },
    notify: (method: QueryNotification, params?: unknown) => {
      if (method !== METHOD.cancelRequest.name)
        throw new TypeError(
          `${method} is not a query notification: notify() sends only $/cancelRequest`,
        );
      if (!closed) engine.tell(METHOD.cancelRequest, params as { id: string });
    },
    onNotification: (method, handler) => serve(method, handler, {}),
    onRequest: (method, handler) => void serve(method, handler, method),
    close: (reason = "the connection closed") => {
      closed = true;
      for (const off of served.values()) off();
      for (const end of waiting) end(new Error(reason));
      waiting.clear();
    },
  };
}

/** A row page code may send as a `kind`, itself: any other object is refused, and what only the kernel sends. */
function sendable(row: Method, kind: Method["kind"]): void {
  if (rowOf(row?.name) !== row || row.kind !== kind || row.admits === undefined)
    throw new TypeError(`${String(row?.name)}: not a ${kind} of METHOD that the page sends`);
}

/** A worker's timeout as the page's error: `timeout`, naming the output if it was a run's (D57). */
function asTimeout(error: unknown, output: string | undefined): unknown {
  if (!(error instanceof Timeout)) return error;
  return new PlaygroundError("timeout", error.message, {
    ...(output === undefined ? {} : { output }),
    ...(error.step === undefined ? {} : { step: error.step }),
    ...(error.ms === undefined ? {} : { ms: error.ms }),
  });
}

/**
 * Opens a connection to `language`'s engine for one document: finds the package, picks the
 * registry (base, scope, remote, and a registry of its own for foreign code) and holds the engine until `close()`.
 */
export async function open(language: string, options: OpenOptions): Promise<Connection> {
  startReader();
  const choice = chooseRemote(options.remote);
  if (choice.kind === "unknown")
    throw new PlaygroundError(
      "remote-unknown",
      `remote ${JSON.stringify(choice.name)} is not one of this site's remotes: name one that configure({ remotes }) holds, or "off"`,
    );
  const page = registry(
    options.base ?? defaultBase(),
    options.scope ?? "",
    choice.kind === "use" ? choice.remote : undefined,
  );
  // A foreign package, or foreign code, runs in a registry of its own at the default (D115).
  // The page's registry holds the package's entry (its engine is made only when used).
  const probe = await page.language(language);
  const foreignPackage = probe.provenance === "foreign";
  const foreign = foreignPackage || ownEngine(options.trust);
  const followed = options.follows === undefined ? undefined : lines.get(options.follows);
  const line: Line =
    followed?.page === page
      ? followed
      : { page, admission: followed?.admission ?? new Admission(), foreign: undefined };
  // One registry of its own for the foreign code of one line of connections, as for one document.
  if (foreign && !line.foreign) line.foreign = page.foreign({ remote: !foreignPackage });
  const chosen: Registry = foreign ? (line.foreign as Registry) : page;
  const l = chosen === page ? probe : await chosen.language(language);
  const uri = typeof options.uri === "string" ? options.uri : options.uri(l.manifest);
  const connection = connect(l, chosen, uri, foreign, foreignPackage, line.admission);
  lines.set(connection, line);
  return connection;
}

/** Connections that follow each other for one document: the reader's consents, and the registry of its foreign code. */
interface Line {
  readonly page: Registry;
  readonly admission: Admission;
  foreign: Registry | undefined;
}

const lines = new WeakMap<Connection, Line>();

/** What the reader's agreement to a remote is kept under: for a foreign document its text and context alone (D115); for another, nothing, and it holds for the engine. */
const consentKey = (why: Why | undefined): string | undefined => {
  const d = why?.document;
  return d?.provenance === "foreign" ? admissionKey(d.text, contextOf(d)) : undefined;
};

/** Foreign code runs in an engine of its own, at the default sandbox, on every page (D109 row 7, D115). */
const ownEngine = (trust: Provenance | undefined) => trust === "foreign";

function connect(
  l: Language,
  holder: Registry,
  uri: string,
  foreign: boolean,
  foreignPackage: boolean,
  admission: Admission,
): Connection {
  const id = l.manifest.id;
  const release = holder.hold(id);
  let closed = false;
  /** The roles this connection started (D113); an engine that stops or restarts forgets them. */
  const startedRoles = new Set<Role>();
  /** The roles being started now, each with the start that has it. */
  const starting = new Map<Role, Promise<void>>();
  const offIdle = l.engine.onState((s) => {
    // A restart may come back without a worker that the remote refused (D125).
    if (s.kind === "idle" || s.kind === "restarting") startedRoles.clear();
  });
  /** The last reason given: the remote's consent is asked of this document (D115). */
  let lastWhy: Why | undefined;
  const live = () => {
    if (closed) throw new PlaygroundError("cancelled", "the connection is closed");
  };
  const noted = (why: Why) => {
    live();
    lastWhy = why;
  };
  /** Whose calls and handlers the engine takes these for. */
  const owner: Owner = Object.freeze({ uri });
  /** What this connection serves, taken back when it closes. */
  const serves = new Set<Disposer>();
  const link = queryLink(l.engine);
  const facts: PackageFacts = Object.freeze({
    manifest: l.manifest,
    build: l.build,
    base: l.base,
    grammar: l.grammar,
    grammarSource: l.grammarSource,
    index: l.index,
    root: l.root,
    provenance: l.provenance,
    get download() {
      return Object.freeze({ ...l.engine.download });
    },
    downloadOf: (roles: readonly Role[]) => Object.freeze({ ...l.engine.downloadOf(roles) }),
  });

  const admitting: Connection["admission"] = Object.freeze({
    admit: (why: Why) => {
      noted(why);
      admission.admit("run", why);
    },
    reader: (by: By) => admission.reader(by),
    carry: (before: string, after: string) => admission.carry(before, after),
    dropCarry: () => admission.dropCarry(),
  });

  const remote: Connection["remote"] = Object.freeze({
    get facts() {
      const r = l.engine.remote;
      return r ? Object.freeze({ name: r.name, host: r.host }) : undefined;
    },
    get workers() {
      return Object.freeze([...l.engine.remoteWorkers]);
    },
    get consented() {
      return l.remoteAllowed(consentKey(lastWhy));
    },
    allow: (by: By) => {
      const press = admission.press(by);
      const host = l.engine.remote?.host;
      if (!press || host === undefined) return false;
      const key = consentKey(lastWhy);
      if (key !== undefined) {
        if (!press.asked.has(host)) return false;
        l.allowRemote(key);
      } else {
        if (!press.hosts.has(host)) return false;
        l.allowRemote();
      }
      return true;
    },
    names: (element: Element, o: { question?: boolean } = {}) => {
      const host = l.engine.remote?.host;
      return host === undefined ? () => {} : nameHost(element, host, o.question === true);
    },
  });

  /** Starts the `roles`' workers: a role this connection started and the engine still runs needs no second call; one being started is waited for, not asked for again. */
  const startRoles = async (roles: readonly Role[], initialize?: unknown): Promise<void> => {
    const missing = roles.filter((r) => !(startedRoles.has(r) && l.engine.state.kind === "ready"));
    const fresh = missing.filter((r) => !starting.has(r));
    let mine: Promise<void> | undefined;
    if (fresh.length > 0) {
      let done = () => {};
      let fail = (_: unknown) => {};
      mine = new Promise<void>((resolve, reject) => {
        done = resolve;
        fail = reject;
      });
      // Marked before the engine is asked: its state may change, and a listener start again, at once.
      for (const r of fresh) starting.set(r, mine);
      const settle = () => {
        for (const r of fresh) starting.delete(r);
      };
      l.engine.activate(fresh, initialize === undefined ? {} : { initialize }).then(
        () => {
          for (const r of fresh) startedRoles.add(r);
          settle();
          done();
        },
        (error: unknown) => {
          settle();
          fail(error);
        },
      );
    }
    await Promise.all([
      ...missing.filter((r) => !fresh.includes(r)).map((r) => starting.get(r)),
      mine,
    ]);
  };

  /** The parameters, if they fit the row and speak of this connection's own document. */
  const checked = <P>(row: Method<P>, params: unknown): P => {
    const read = validate(row.params, params);
    const { output } = (params ?? {}) as { output?: string };
    if (!read.ok)
      throw new PlaygroundError(
        "protocol",
        `${row.name}: ${formatIssues(read.issues)}`,
        typeof output === "string" ? { output } : {},
      );
    if (row.document && row.document(read.value as never) !== uri)
      throw new TypeError(`${row.name}: a connection speaks of its own document, ${uri}`);
    return read.value;
  };

  /**
   * Admits a check or a run: the composed text and, of a foreign document, the text the workers
   * hold, for that is what they evaluate. An item's action names no text, so only the held one counts.
   */
  const admitted = (row: Method, cls: "check" | "run", why: Why, sent: unknown): void => {
    const { context = [] } = own(Object(sent) as { context?: ContextFile[] });
    admitContext(why, context);
    const foreign = why.document.provenance === "foreign";
    const held = foreign ? l.engine.text(uri) : undefined;
    if (held === undefined || row !== METHOD.action) admission.admit(cls, why);
    if (held !== undefined) admission.admit(cls, why, held);
  };

  /** `Calls.call`. All of it up to the sending, or up to the workers' start, happens at once. */
  const call = async (
    row: Method,
    params: unknown,
    options: Asking & { why?: Why | undefined } = {},
  ): Promise<unknown> => {
    sendable(row, "request");
    live();
    // A reason nobody gave is none, whatever another script put on `Object.prototype`.
    const { why, ...asking } = own(options);
    let given = params;
    if (row.admits !== "none") {
      if (!why) throw new TypeError(`${row.name} needs why: who asks, about which document`);
      noted(why);
      // The workers may start before this is sent: it is what was admitted, whatever becomes of the caller's object.
      given = structuredClone(params);
    }
    const sent = checked(row, given);
    if (why && row.admits !== "none") admitted(row, row.admits as "check" | "run", why, sent);
    try {
      return await l.engine.call(row, sent, { ...asking, owner });
    } catch (error) {
      throw asTimeout(error, (sent as { output?: string } | undefined)?.output);
    }
  };

  const tell = (row: Method, params: unknown): void => {
    sendable(row, "notification");
    if (row.admits !== "none")
      throw new TypeError(`${row.name} needs an admission: call() takes it`);
    if (!closed) l.engine.tell(row, checked(row, params));
  };

  const on = <P, R>(row: WorkerMethod<P, R>, handler: Handler<P, R>): Disposer => {
    live();
    const off = l.engine.serve(row, handler, owner);
    const dispose = () => {
      serves.delete(dispose);
      off();
    };
    serves.add(dispose);
    return dispose;
  };

  const initialize: Handshake["initialize"] = async (params, why, options = {}) => {
    const { roles = ["lsp"], timeoutMs } = own(options);
    noted(why);
    admission.admit("check", why);
    const named = naming(checked(METHOD.initialize, params), l.engine.hostFeatures());
    await startRoles(roles, named);
    return l.engine.initialize(named, timeoutMs);
  };

  const run = (
    row: Method,
    params: unknown,
    why: Why,
    onItems?: (items: Item[]) => void,
    signal?: AbortSignal,
    limits: RunLimits = {},
  ) => {
    const { timeoutMs, onStep } = own(limits);
    const during = heard(onItems, onStep);
    return call(row, params, { why, signal, timeoutMs, during }) as Promise<never>;
  };

  const connection: Connection = {
    call: call as Calls["call"],
    tell,
    on,
    initialize,
    package: facts,
    admission: admitting,
    remote,
    manifest: l.manifest,
    uri,
    foreign,
    get state() {
      return l.engine.state;
    },
    get failure() {
      return l.engine.failure;
    },
    get download() {
      return facts.download;
    },
    downloadOf: facts.downloadOf,
    get negotiated() {
      const n = l.engine.negotiated;
      return Object.freeze({ host: [...n.host], worker: [...n.worker] });
    },
    get remoteWorkers() {
      return remote.workers;
    },
    get holders() {
      return holder.holders(id);
    },
    packageProvenance: foreignPackage ? "foreign" : "site",
    suits: (trust) => foreignPackage || ownEngine(trust) === foreign,
    get consented() {
      return remote.consented;
    },
    names: remote.names,
    allowRemote: remote.allow,
    onState: (handler) => l.engine.onState(handler),
    autorun: () => autorunGate(),
    ...admitting,
    start: async (role, why, options = {}) => {
      noted(why);
      admission.admit(role === "lsp" ? "check" : "run", why);
      await startRoles(own(options).roles ?? [role === "lsp" ? "lsp" : "outputs"]);
    },
    sync: (message, why) => {
      // A closed connection's document is gone with it: a late `didClose` has nowhere to go.
      if (closed) return;
      noted(why);
      const row = synced.get(message.method);
      if (!row) throw new TypeError(`${String(message.method)} is not document sync`);
      const admits = row !== METHOD.didClose && why.document.provenance === "foreign";
      l.engine.sync(
        row,
        checked(row, message.params),
        admits ? (text) => admission.admit("check", why, text) : undefined,
      );
    },
    lsp: async (params, why, options) => ({
      result: await initialize(params, why, options),
      link: queryLink(l.engine),
    }),
    produce: (params, ...rest) => run(METHOD.produce, params, ...rest),
    action: (params, ...rest) => run(METHOD.action, params, ...rest),
    request: (method, params, options) => {
      live();
      return link.request(method, params, options);
    },
    notify: (method, params) => {
      live();
      link.notify(method, params);
    },
    shared: (key, make, close) => l.shared(`page:${key}`, make, close),
    unshare: (key, value) => l.unshare(`page:${key}`, value),
    reset: async () => {
      await call(METHOD.reset, undefined);
    },
    release: (refs) => {
      if (!closed) l.engine.release([...refs]);
    },
    stop: () => {
      if (!closed && holder.holders(id) <= 1) l.engine.close();
    },
    close: () => {
      if (closed) return;
      closed = true;
      for (const off of [...serves]) off();
      offIdle();
      release();
    },
  };
  return Object.freeze(connection);
}
