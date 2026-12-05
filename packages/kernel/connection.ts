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
import {
  type ActionParams,
  ErrorCodes,
  failure,
  isNotification,
  isRequest,
  type Item,
  type Manifest,
  notification,
  parseMessage,
  PlaygroundError,
  type ProduceParams,
  type ProduceResult,
  type Role,
} from "../protocol/index.ts";
import { Admission, type Provenance, type Why } from "./admit.ts";
import type { CatalogEntry } from "./catalog.ts";
import { chooseRemote, defaultBase, sandboxSettings } from "./config.ts";
import type { EngineState, RunLimits } from "./engine.ts";
import { type Language, type Registry, registry } from "./registry.ts";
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

/** The shape `@codemirror/lsp-client` connects to. */
export interface Transport {
  send(message: string): void;
  subscribe(handler: (message: string) => void): void;
  unsubscribe(handler: (message: string) => void): void;
}

export interface OpenOptions {
  /** Where the built directory is (default: `settings().base`). */
  base?: string | URL;
  /** Playgrounds share an engine only within a scope (D63). */
  scope?: string;
  /** A remote of `configure({ remotes })` by name, or `"off"` (D93); absent: the site's default remote. */
  remote?: string;
  /**
   * The document's provenance (D105): foreign code runs in an engine of its own, at the
   * default sandbox, whenever the page's sandbox lowers anything (today: a `network` list).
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
  /** Whether this connection's engine is the one a document of `trust` runs in (else open another, `follows` this). */
  suits(trust: Provenance): boolean;
  onState(handler: (state: EngineState) => void): () => void;
  /** A run's admission (D105), alone: refused with `foreign-code`; the reader's run is recorded as consent. */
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
  /** Sends this connection's document to the workers; nothing once the connection is closed. */
  sync(message: DocumentSync, why: Why): void;
  /** The language server's `initialize` and `initialized`; the server's answer, and a link for its queries. */
  lsp(
    params: Record<string, unknown>,
    why: Why,
    options?: { timeoutMs?: number; roles?: readonly Role[] },
  ): Promise<{ result: unknown; link: QueryLink }>;
  /** The editor library's connection to the server (until D114): queries, and its documents' sync through their own connections. */
  transport(why: Why): Transport;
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
  /** The reader agreed that code goes to the site's remote (D93). */
  allowRemote(): void;
  /** Forgets every session in the workers. */
  reset(): Promise<void>;
  /** The page no longer shows items holding these refs. */
  release(refs: readonly string[]): void;
  /** Stops the engine, unless another playground holds it. */
  stop(): void;
  /** Lets go of the engine; the connection does nothing more. */
  close(): void;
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
 * registry (base, scope, remote, and a registry of its own for foreign code when the page's
 * sandbox lowers anything) and holds the engine until `close()`.
 */
export async function open(language: string, options: OpenOptions): Promise<Connection> {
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
  const foreign = ownEngine(options.trust);
  const followed = options.follows === undefined ? undefined : lines.get(options.follows);
  const line: Line =
    followed?.page === page
      ? followed
      : { page, admission: followed?.admission ?? new Admission(), foreign: undefined };
  // One registry of its own for the foreign code of one line of connections, as for one document.
  if (foreign && !line.foreign) line.foreign = page.foreign();
  const chosen: Registry = foreign ? (line.foreign as Registry) : page;
  const l = await chosen.language(language);
  const uri = typeof options.uri === "string" ? options.uri : options.uri(l.manifest);
  const connection = connect(l, chosen, uri, foreign, line.admission);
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

/** Foreign code runs in an engine of its own whenever the page's sandbox lowers anything (D105: today, a `network` list). */
const ownEngine = (trust: Provenance | undefined) =>
  trust === "foreign" && sandboxSettings().network.length > 0;

function connect(
  l: Language,
  holder: Registry,
  uri: string,
  foreign: boolean,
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
  /** The last reason given: the library client's sync of this document goes under it. */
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
  /** This document's sync, as it arrives from the library client. */
  const owned = (text: string) => {
    if (closed || !lastWhy) return;
    admission.sync(lastWhy);
    l.engine.channel.send(text);
  };
  l.owners.set(uri, owned);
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
    grammarData: l.grammarData,
    index: l.index,
    root: l.root,
  });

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
    suits: (trust) => ownEngine(trust) === foreign,
    onState: (handler) => l.engine.onState(handler),
    admit: (why) => {
      noted(why);
      admission.run(why);
    },
    start: async (role, why, options = {}) => {
      noted(why);
      if (role === "run") admission.run(why);
      else if (role === "action") admission.action(why);
      else admission.lsp(why);
      const roles = options.roles ?? (role === "lsp" ? ["lsp" as const] : ["outputs" as const]);
      // A role this connection started and the engine still runs needs no second call; one being
      // started is waited for, not asked for again.
      const missing = roles.filter(
        (r) => !(startedRoles.has(r) && l.engine.state.kind === "ready"),
      );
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
        l.engine.activate(fresh).then(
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
    },
    sync: (message, why) => {
      // A closed connection's document is gone with it: a late `didClose` has nowhere to go.
      if (closed) return;
      noted(why);
      if (!SYNC.has(message.method))
        throw new TypeError(`${String(message.method)} is not document sync`);
      if (message.params.textDocument.uri !== uri)
        throw new TypeError(`a connection syncs its own document, ${uri}`);
      admission.sync(why);
      send(message);
    },
    lsp: async (params, why, options = {}) => {
      noted(why);
      admission.lsp(why);
      await l.engine.activate(options.roles ?? ["lsp"]);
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
    transport: (why) => {
      noted(why);
      admission.lsp(why);
      const own = new Set<(message: string) => void>();
      const answer = (text: string) => {
        for (const handler of [...own]) handler(text);
      };
      return {
        send: (text) => {
          const message = parseMessage(text);
          if (message instanceof Error) return;
          if (isRequest(message)) {
            if (
              queries.has(message.method) ||
              message.method === "initialize" ||
              message.method === "shutdown"
            )
              l.engine.channel.send(text);
            else
              queueMicrotask(() =>
                answer(
                  JSON.stringify(
                    failure(
                      message.id,
                      ErrorCodes.MethodNotFound,
                      `${message.method} is not sent from the page`,
                    ),
                  ),
                ),
              );
          } else if (isNotification(message)) {
            if (SYNC.has(message.method)) {
              const target = (message.params as { textDocument?: { uri?: unknown } } | undefined)
                ?.textDocument?.uri;
              if (typeof target === "string") l.owners.get(target)?.(text);
            } else if (message.method === "initialized" || queryNotifications.has(message.method))
              l.engine.channel.send(text);
          } else l.engine.channel.send(text);
        },
        subscribe: (handler) => {
          own.add(handler);
          l.engine.channel.subscribe(handler);
        },
        unsubscribe: (handler) => {
          own.delete(handler);
          l.engine.channel.unsubscribe(handler);
        },
      };
    },
    produce: async (params, why, onItems, signal, limits) => {
      noted(why);
      if (params.textDocument.uri !== uri)
        throw new TypeError(`a connection produces for its own document, ${uri}`);
      admission.produce(why, l.engine.text(uri));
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
      admission.action(why);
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
    allowRemote: () => l.allowRemote(),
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
      if (l.owners.get(uri) === owned) l.owners.delete(uri);
      release();
    },
  };
  return Object.freeze(connection);
}
