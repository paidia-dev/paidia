/**
 * A page's connection to a package's engine (docs/plan.md D111): the only way code outside
 * the kernel reaches one. `open()` finds the engine (per base, scope, remote and provenance,
 * D63, D93, D105) and holds it; the connection's methods are the engine's, with admission
 * (`admit.ts`) inside each path that sends a document or makes a worker evaluate it:
 *
 * - `admit(why)`: a run's admission alone, before anything starts (a refused run touches nothing).
 * - `start(role, why)`: starts the workers of the role (D113): `outputs` for a run or an item's
 *   action, `lsp` for the language server; a package's other workers stay unstarted until asked.
 * - `sync(message, why)`: `didOpen`, `didChange`, `didClose` of this connection's document.
 * - `lsp(params, why)`: the language server's `initialize`, and a link for its queries.
 * - `produce`, `action`: an output, an item's button.
 * - `request`, `notify`: queries only, from a closed list (`QUERIES`, `QUERY_NOTIFICATIONS`);
 *   nothing that carries document text or makes a worker evaluate it.
 *
 * Nothing in a connection is a port, a frame or a window: those stay in closures here.
 */
import { documentHash } from "../data/prefix.ts";
import {
  type ActionParams,
  type Infer,
  type Item,
  type Manifest,
  type METHOD,
  type Method,
  notification,
  type PageNotification,
  type PageRequest,
  PlaygroundError,
  type ProduceParams,
  type ProduceResult,
  type Role,
  type WorkerMethod,
} from "../protocol/index.ts";
import { applyChanges } from "../protocol/text.ts";
import { Admission, type By, type Provenance, type Why } from "./admit.ts";
import type { CatalogEntry } from "./catalog.ts";
import type { Autorun } from "../sandbox/switch.ts";
import { chooseRemote, defaultBase } from "./config.ts";
import { nameHost, startReader } from "./reader.ts";
import type { EngineState, RunLimits } from "./engine.ts";
import { autorunGate, type Language, type Registry, registry } from "./registry.ts";
import { Client, Timeout } from "./rpc.ts";

/** The requests `request()` sends: questions about a document, none that changes or runs it. */
export const QUERIES = [
  "textDocument/hover",
  "textDocument/completion",
  "completionItem/resolve",
  "textDocument/signatureHelp",
  "textDocument/definition",
  "textDocument/declaration",
  "textDocument/typeDefinition",
  "textDocument/implementation",
  "textDocument/references",
  "textDocument/documentHighlight",
  "textDocument/foldingRange",
  "textDocument/inlayHint",
  "textDocument/semanticTokens/full",
  "textDocument/codeAction",
  "codeAction/resolve",
  "textDocument/formatting",
  "textDocument/rangeFormatting",
  "textDocument/prepareRename",
  "textDocument/rename",
] as const;

/** A request `request()` sends. */
export type QueryMethod = (typeof QUERIES)[number];

/** The notifications `notify()` sends. */
export const QUERY_NOTIFICATIONS = ["$/cancelRequest"] as const;

export type QueryNotification = (typeof QUERY_NOTIFICATIONS)[number];

const queries = new Set<string>(QUERIES);
const queryNotifications = new Set<string>(QUERY_NOTIFICATIONS);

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

const SYNC = new Set(["textDocument/didOpen", "textDocument/didChange", "textDocument/didClose"]);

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

/** A page's handle on a package's engine. */
export interface Connection {
  readonly manifest: Manifest;
  /** The package as the catalogue knows it. */
  readonly package: Readonly<CatalogEntry>;
  /** This connection's document. */
  readonly uri: string;
  readonly state: EngineState;
  /** Why the engine failed, when its state is `failed`. */
  readonly failure: unknown;
  readonly download: Readonly<{ variant: number; runtime: string; bytes: number }>;
  /** What the reader downloads for these roles, a file two workers list counted once (D113). */
  downloadOf(roles: readonly Role[]): Readonly<{ variant: number; runtime: string; bytes: number }>;
  readonly negotiated: Readonly<{ host: readonly string[]; worker: readonly string[] }>;
  /** The site's remote this engine may use (D93): its name and host. */
  readonly remote: Readonly<{ name: string; host: string }> | undefined;
  /** The workers that would run on the remote now. */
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
  /** A run's admission (D115), alone: refused with `foreign-code`; the reader's press is recorded as consent. */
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
  /** Whether `by` is the reader's press (D115): a trusted, recent event nothing else used; kept for this document's line. */
  reader(by: By): boolean;
  /** The reader typed in the editor, from `before` to `after`: after their first press on a foreign document the new text carries the admission. */
  carry(before: string, after: string): void;
  /** A change that is not the reader's typing: a foreign document's admission stops following its text. */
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
  /**
   * The reader pressed something that agrees to send code to the site's remote (D93, D115): true
   * (and the agreement kept) only if `by` is their press through a registered element that names
   * the host, connected, visible and showing it when pressed; for a foreign document only through
   * the blocking question's own button, and for that text alone. Nothing else agrees.
   */
  allowRemote(by: By): boolean;
  /** Whether the code may go to the remote now (the site's `consent: "site"`, or an agreement above). */
  readonly consented: boolean;
  /**
   * Registers an element that names the remote's host (D115): a press through it, connected,
   * visible and with the host in its text, may send without the blocking question; with
   * `question`, it is that question's button, the only agreement a foreign document takes. The
   * function returned unregisters it. Nothing without a remote.
   */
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

/** Takes back what was set up; a second call does nothing. */
export type Disposer = () => void;

/** What a handler learns beside the parameters. */
export interface HandlerContext {
  /**
   * Aborts when the answer is no longer wanted: the worker cancelled its request, the request it
   * belongs to was cancelled or settled, or the connection closed.
   */
  readonly signal: AbortSignal;
}

/**
 * Serves a method a worker sends. The parameters passed the row's schema; what it returns passes
 * the row's `result` before it is sent (a notification's is ignored).
 */
export type Handler<P, R> = (params: P, context: HandlerContext) => R | Promise<R>;

/** A handler for the time of one request, made by `serve()`. */
export interface Serving {
  readonly row: Method;
  readonly handler: Handler<never, unknown>;
}

/** `serve(row, handler)`: a handler of a row that names what it is valid `during`, for `CallOptions.during`. */
export type Serve = <P, R>(
  row: WorkerMethod<P, R> & { readonly during: readonly string[] },
  handler: NoInfer<Handler<P, R>>,
) => Serving;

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
 *
 * A type alone so far: `Connection` has a member for each method instead.
 */
export interface Calls {
  /**
   * Sends a request; resolves with the answer once the row's schema passed it. Where the row says
   * `deferred`, that is a `Deferred`, read through its `validate()`. A row that admits a check or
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
 *
 * A type alone so far: `Connection` has `lsp()` instead.
 */
export interface Handshake {
  /**
   * Admits a check, starts the workers of `roles`, sends every running worker `initialize` with
   * `params`, then `initialized`, and resolves with their answer, merged.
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

/** The text a document sync leaves in the worker, given what it held: undefined for a close. */
function textAfter(
  message: { method: string; params?: unknown },
  held: string | undefined,
): string | undefined {
  const p = message.params as {
    textDocument?: { text?: string };
    contentChanges?: Parameters<typeof applyChanges>[1];
  };
  if (message.method === "textDocument/didOpen") return p.textDocument?.text;
  if (message.method !== "textDocument/didChange" || !p.contentChanges) return undefined;
  const whole = p.contentChanges.some((c) => !c.range);
  return held === undefined && !whole ? undefined : applyChanges(held ?? "", p.contentChanges);
}

/** A guarded link over a new client on the engine's channel: queries only. */
function queryLink(client: Client): QueryLink {
  return {
    request: <T>(method: QueryMethod, params?: unknown, options: { timeoutMs?: number } = {}) => {
      if (!queries.has(method))
        throw new TypeError(`${method} is not a query: request() sends only ${QUERIES.join(", ")}`);
      const pending = client.request<T>(method, params, options);
      return { result: pending.result, cancel: () => pending.cancel() };
    },
    notify: (method: QueryNotification, params?: unknown) => {
      if (!queryNotifications.has(method))
        throw new TypeError(
          `${method} is not a query notification: notify() sends only $/cancelRequest`,
        );
      client.notify(method, params);
    },
    onNotification: (method, handler) => client.onNotification(method, handler),
    onRequest: (method, handler) => client.onRequest(method, handler),
    close: (reason) => client.close(reason),
  };
}

/** A worker's timeout as the page's error: `timeout`, naming the output (D57). */
function asTimeout(error: unknown, output: string): unknown {
  if (!(error instanceof Timeout)) return error;
  return new PlaygroundError("timeout", error.message, {
    output,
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
  /** The roles this connection started (D113); an engine that stops forgets them. */
  const startedRoles = new Set<Role>();
  /** The roles being started now, each with the start that has it. */
  const starting = new Map<Role, Promise<void>>();
  const offIdle = l.engine.onState((s) => {
    if (s.kind === "idle") startedRoles.clear();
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
  const send = (message: { method: string; params: unknown }) =>
    l.engine.channel.send(JSON.stringify(notification(message.method, message.params)));
  /** The engine's query link, shared by its connections until it stops. */
  const queriesLink = () =>
    l.shared(
      "kernel:queries",
      // Ids of its own: other clients share the channel (D85).
      () => queryLink(new Client(l.engine.channel, { idPrefix: "q-" })),
      (k) => k.close("the engine stopped"),
    );
  const entry: Readonly<CatalogEntry> = Object.freeze({
    manifest: l.manifest,
    build: l.build,
    base: l.base,
    grammar: l.grammar,
    grammarSource: l.grammarSource,
    index: l.index,
    root: l.root,
    provenance: l.provenance,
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

  const connection: Connection = {
    manifest: l.manifest,
    package: entry,
    uri,
    foreign,
    get state() {
      return l.engine.state;
    },
    get failure() {
      return l.engine.failure;
    },
    get download() {
      return Object.freeze({ ...l.engine.download });
    },
    downloadOf: (roles) => Object.freeze({ ...l.engine.downloadOf(roles) }),
    get negotiated() {
      const n = l.engine.negotiated;
      return Object.freeze({ host: [...n.host], worker: [...n.worker] });
    },
    get remote() {
      const r = l.engine.remote;
      return r ? Object.freeze({ name: r.name, host: r.host }) : undefined;
    },
    get remoteWorkers() {
      return Object.freeze([...l.engine.remoteWorkers]);
    },
    get holders() {
      return holder.holders(id);
    },
    packageProvenance: foreignPackage ? "foreign" : "site",
    suits: (trust) => foreignPackage || ownEngine(trust) === foreign,
    get consented() {
      const d = lastWhy?.document;
      return l.remoteAllowed(d?.provenance === "foreign" ? documentHash(d.text) : undefined);
    },
    names: (element, o = {}) => {
      const host = l.engine.remote?.host;
      return host === undefined ? () => {} : nameHost(element, host, o.question === true);
    },
    allowRemote: (by) => {
      const press = admission.press(by);
      const host = l.engine.remote?.host;
      if (!press || host === undefined) return false;
      const d = lastWhy?.document;
      if (d?.provenance === "foreign") {
        if (!press.asked.has(host)) return false;
        l.allowRemote(documentHash(d.text));
      } else {
        if (!press.hosts.has(host)) return false;
        l.allowRemote();
      }
      return true;
    },
    onState: (handler) => l.engine.onState(handler),
    autorun: () => autorunGate(),
    admit: (why) => {
      noted(why);
      admission.admit("run", why);
    },
    reader: (by) => admission.reader(by),
    carry: (before, after) => admission.carry(before, after),
    dropCarry: () => admission.dropCarry(),
    start: async (role, why, options = {}) => {
      noted(why);
      admission.admit(role === "lsp" ? "check" : "run", why);
      await startRoles(options.roles ?? (role === "lsp" ? ["lsp" as const] : ["outputs" as const]));
    },
    sync: (message, why) => {
      // A closed connection's document is gone with it: a late `didClose` has nowhere to go.
      if (closed) return;
      noted(why);
      if (!SYNC.has(message.method))
        throw new TypeError(`${String(message.method)} is not document sync`);
      if (message.params.textDocument.uri !== uri)
        throw new TypeError(`a connection syncs its own document, ${uri}`);
      if (message.method !== "textDocument/didClose" && why.document.provenance === "foreign") {
        const sent = textAfter(message, l.engine.text(uri)) ?? why.document.text;
        admission.admit("check", why, sent);
      }
      send(message);
    },
    lsp: async (params, why, options = {}) => {
      noted(why);
      admission.admit("check", why);
      await startRoles(options.roles ?? ["lsp"], params);
      const client = new Client(l.engine.channel);
      try {
        const result = await client.request("initialize", params, {
          timeoutMs: options.timeoutMs ?? 120_000,
        }).result;
        client.notify("initialized", {});
        return { result, link: queryLink(client) };
      } catch (error) {
        client.close();
        throw error;
      }
    },
    produce: async (params, why, onItems, signal, limits) => {
      noted(why);
      if (params.textDocument.uri !== uri)
        throw new TypeError(`a connection produces for its own document, ${uri}`);
      admission.admit("run", why);
      // The text the worker holds is admitted too: a stale one the reader never ran is not run.
      const held = l.engine.text(uri);
      if (held !== undefined && why.document.provenance === "foreign")
        admission.admit("run", why, held);
      try {
        return await l.engine.produce(params, onItems, signal, limits);
      } catch (error) {
        throw asTimeout(error, params.output);
      }
    },
    action: async (params, why, onItems, signal, limits) => {
      noted(why);
      if (params.textDocument.uri !== uri)
        throw new TypeError(`a connection acts on its own document, ${uri}`);
      admission.admit(
        "run",
        why,
        why.document.provenance === "foreign"
          ? (l.engine.text(uri) ?? why.document.text)
          : why.document.text,
      );
      try {
        return await l.engine.action(params, onItems, signal, limits);
      } catch (error) {
        throw asTimeout(error, params.output);
      }
    },
    request: (method, params, options) => {
      live();
      return queriesLink().request(method, params, options);
    },
    notify: (method, params) => {
      live();
      queriesLink().notify(method, params);
    },
    shared: (key, make, close) => l.shared(`page:${key}`, make, close),
    unshare: (key, value) => l.unshare(`page:${key}`, value),
    reset: async () => {
      live();
      await l.engine.reset();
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
      offIdle();
      release();
    },
  };
  return Object.freeze(connection);
}
