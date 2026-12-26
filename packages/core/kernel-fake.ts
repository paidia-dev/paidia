/**
 * The kernel's registry, faked for the model's tests (docs/plan.md D111). A test mocks the
 * registry module so that `registry(base, scope)` gives the fake its rig registered under
 * that scope; `open()`, the connection and admission then run for real, over an engine the
 * test drives:
 *
 *   const fakes = vi.hoisted(() => new Map<string, unknown>());
 *   vi.mock("../kernel/registry.ts", () => ({ registry: (_b: unknown, s: string) => fakes.get(s) }));
 *
 * Beside it a store for those tests, `noStorage()`, which keeps nothing.
 *
 * Not shipped (`tsconfig.npm.json` excludes it).
 */
import type { Channel } from "../kernel/channel.ts";
import type { Asking, EngineState } from "../kernel/engine.ts";
import type { Judge } from "../kernel/engine/documents.ts";
import type { Grammar } from "../kernel/grammar.ts";
import { type Disposer, type MethodHandler, type Owner, Peer } from "../kernel/peer.ts";
import { freeze, own } from "../protocol/freeze.ts";
import {
  type Infer,
  type DocumentContext,
  type Item,
  type Manifest,
  type Message,
  NO_CONTEXT,
  METHOD,
  type Method,
  PlaygroundError,
  ROLES,
} from "../protocol/index.ts";
import type { ProgramStorage } from "./storage.ts";

/** A store that holds nothing and keeps nothing: a test puts its own `load` or `save` over it. */
export function noStorage(): ProgramStorage {
  return {
    list: async () => ({ entries: [] }),
    load: async () => undefined,
    save: async (key) => ({ key: key ?? crypto.randomUUID(), updated: new Date().toISOString() }),
    delete: async () => {},
  };
}

/** What the connection reads of an engine before anything runs; a test's engine has the rest. */
export interface EngineLike {
  readonly state: EngineState;
  onState(handler: (state: EngineState) => void): () => void;
}

/** What a test's engine may have of the old kind: a string channel, and a function per output. */
interface Told extends EngineLike {
  readonly channel: Channel;
  readonly negotiated?: { readonly host: readonly string[]; readonly worker: readonly string[] };
  produce(...run: unknown[]): Promise<unknown>;
  action(...run: unknown[]): Promise<unknown>;
  /** What the model sent with `playground/reset`. */
  reset(params?: unknown): Promise<void>;
}

/**
 * The members of an engine that go by the protocol's rows, over a test engine's `channel`; a run
 * goes to its `produce` or `action`, with the handlers for its items and its steps. The text each
 * document was synced to is its `text`, unless the engine says that itself, and what went with it its
 * `context`.
 */
function byRows(engine: Told) {
  let made: Peer | undefined;
  /** What each document was synced to (whole texts only: a ranged change forgets it). */
  const texts = new Map<string, string>();
  const contexts = new Map<string, DocumentContext>();
  /** What was last told of each document, and whether it stayed here. */
  const kept = new Map<
    string,
    { here: boolean; row: Method; params: unknown; context: DocumentContext }
  >();
  const peer = (): Peer => {
    if (made) return made;
    const own = new Peer({
      send: (message) => engine.channel.send(JSON.stringify(message)),
      negotiated: () => engine.negotiated ?? { host: [], worker: [] },
      malformed: () => {},
    });
    // The test's engine is one worker for both roles, started long ago.
    const from = { serves: ROLES, initialized: true };
    engine.channel.subscribe((text) => void own.receive(JSON.parse(text) as Message, from));
    made = own;
    return own;
  };
  engine.onState((state) => {
    if (state.kind === "idle")
      made?.stop(new PlaygroundError("cancelled", "the connection closed"));
  });
  /** What goes with a text is told first, if it is another than the worker has. */
  const hear = (
    uri: string,
    version: number | undefined,
    row: Method,
    params: unknown,
    context: DocumentContext,
  ): void => {
    if (JSON.stringify(context) !== JSON.stringify(contexts.get(uri) ?? NO_CONTEXT))
      peer().tell(METHOD.documentContext, { ...context, textDocument: { uri, version } });
    contexts.set(uri, context);
    peer().tell(row, params);
  };
  return {
    call: async (row: Method, params: unknown, options: Asking = {}): Promise<unknown> => {
      if (row === METHOD.reset) return engine.reset(params);
      if (row !== METHOD.produce && row !== METHOD.action)
        return peer().call(row, params, options).result;
      const { signal = new AbortController().signal, timeoutMs } = own(options);
      const hand = (its: Method) => (said: unknown) => {
        for (const { row, handler } of options.during ?? [])
          if (row === its) void (handler as MethodHandler<unknown, unknown>)(said, { signal });
      };
      return engine[row === METHOD.produce ? "produce" : "action"](
        params,
        (items: Item[]) => hand(METHOD.items)({ request: 1, items }),
        options.signal,
        {
          timeoutMs,
          onStep: (step: string) => hand(METHOD.progress)({ request: 1, step }),
          took: options.took,
          anew: options.anew,
        },
      );
    },
    tell: (row: Method, params: unknown): void => peer().tell(row, params),
    sync: (
      row: Method,
      params: unknown,
      admit?: Judge,
      context: DocumentContext = NO_CONTEXT,
    ): void => {
      const { textDocument, contentChanges } = params as {
        textDocument: { uri: string; version?: number; text?: string };
        contentChanges?: { range?: unknown; text: string }[];
      };
      const text = textDocument.text ?? contentChanges?.findLast((change) => !change.range)?.text;
      const here = admit?.(text) === "here";
      if (row === METHOD.didClose || text === undefined) texts.delete(textDocument.uri);
      else texts.set(textDocument.uri, text);
      const { uri, version } = textDocument;
      kept.set(uri, { here, row, params, context });
      // Its one worker runs where the test's remote is: a text that stays in the browser reaches it not (D249).
      if (here) return;
      hear(uri, version, row, params, context);
    },
    ...("text" in engine ? {} : { text: (uri: string) => texts.get(uri) }),
    context: (uri: string) => contexts.get(uri),
    goes: (uri: string): boolean => kept.get(uri)?.here === false,
    keepHere: (uri: string, here: boolean): void => {
      const doc = kept.get(uri);
      if (!doc || doc.here === here) return;
      kept.set(uri, { ...doc, here });
      if (here) peer().tell(METHOD.didClose, { textDocument: { uri } });
      else hear(uri, 1, doc.row, doc.params, doc.context);
    },
    serve: (row: Method, handler: MethodHandler<unknown, unknown>, owner: Owner): Disposer =>
      peer().serve(row, handler, owner),
    hostFeatures: (): string[] => peer().hostFeatures(),
    initialize: async (
      params: Infer<typeof METHOD.initialize.params>,
      timeoutMs?: number,
    ): Promise<unknown> => {
      const answer = await peer().call(METHOD.initialize, params, { timeoutMs }).result;
      peer().tell(METHOD.initialized, {});
      return answer;
    },
  };
}

/** A package as the registry knows it, over `engine`. */
export function fakeLanguage(options: {
  manifest: Manifest;
  engine: EngineLike;
  allowRemote?: (hash?: string, check?: boolean) => void;
  remoteAllowed?: (hash?: string) => boolean;
  provenance?: "site" | "foreign";
  grammarData?: unknown;
}): unknown {
  // An engine made for a test says no more than the test needs; the kernel's own has it all.
  if (!("call" in options.engine)) Object.assign(options.engine, byRows(options.engine as Told));
  // The handle's alone: nothing is made ready ahead of a test's engine (D175).
  if (!("preload" in options.engine))
    Object.assign(options.engine, {
      preload: async () => ({ ready: false }),
      onDownload: () => () => {},
    });
  // Nor does a test's engine sleep, unless it says so (D240).
  if (!("resting" in options.engine))
    Object.assign(options.engine, { resting: () => undefined, wake: () => {} });
  // Where it has no rows of its own, no text of it is kept from a remote (D249).
  if (!("goes" in options.engine))
    Object.assign(options.engine, { goes: () => true, keepHere: () => {} });
  const agreed = new Set<string>();
  let runAgreed = false;
  /** The keys an autorun's text is kept under (D123). */
  const autorun = new Set<string>();
  const shared = new Map<
    string,
    { value: unknown; close?: ((value: never) => void) | undefined }
  >();
  // What was kept for the engine goes with it, as in the registry.
  options.engine.onState((state) => {
    if (state.kind !== "idle") return;
    const kept = [...shared.values()];
    shared.clear();
    for (const { value, close } of kept) close?.(value as never);
  });
  // A test that answers `remoteAllowed` itself speaks for the site: every text of the page's goes.
  const agrees = (turned: boolean): boolean =>
    options.remoteAllowed?.() === true || (agreed.has("") && turned);
  const entry = {
    // Frozen to its leaves, as the package index freezes what it validated.
    manifest: freeze(structuredClone(options.manifest)),
    base: new URL("https://example.test/pg/toy/"),
    root: new URL("https://example.test/pg/index.json"),
    index: { packages: [] },
    grammar: "source.toy",
    grammarSource: () =>
      Promise.resolve({
        grammar: (options.grammarData ?? {
          name: "toy",
          scopeName: "source.toy",
          patterns: [],
        }) as Grammar,
      }),
    engine: options.engine,
    provenance: options.provenance ?? "site",
    allowRemote: (hash?: string, check = false) => {
      agreed.add(hash ?? "");
      if (hash === undefined) runAgreed ||= !check;
      options.allowRemote?.(hash, check);
    },
    remoteAllowed: options.remoteAllowed ?? ((hash?: string) => agreed.has(hash ?? "")),
    get agreed() {
      return agrees(true);
    },
    get agreedToRun() {
      return options.remoteAllowed?.() === true || runAgreed;
    },
    agrees,
    // An autorun's text, kept as an agreement for that text alone (D123).
    autoran: (key: string) => {
      if (agreed.has(key)) return () => {};
      autorun.add(key);
      agreed.add(key);
      return () => {
        autorun.delete(key);
        agreed.delete(key);
      };
    },
    weighs: (turned: boolean) => (agreed.has("") || autorun.size > 0) && !agrees(turned),
    holds: () => {},
    shared: <T>(key: string, make: () => T, close?: (value: T) => void): T => {
      const kept = shared.get(key);
      if (kept) return kept.value as T;
      const value = make();
      shared.set(key, { value, close: close as ((value: never) => void) | undefined });
      return value;
    },
    unshare: (key: string, value: unknown) => {
      if (shared.get(key)?.value === value) shared.delete(key);
    },
  };
  return entry;
}

export interface FakeRegistry {
  readonly packages: { language(name: string): Promise<unknown> };
  hold(name: string): Promise<{ language: unknown; release(): void }>;
  foreign(options?: { remote?: boolean }): FakeRegistry;
}

/**
 * A registry whose `language` the test writes, a package's entry and its engine in one; `foreign`
 * makes the registry of foreign code (D105).
 */
export function fakeRegistry(
  language: (name: string) => Promise<unknown>,
  foreign?: () => FakeRegistry,
): FakeRegistry {
  const registry: FakeRegistry = {
    packages: { language },
    hold: async (name) => ({ language: await language(name), release: () => {} }),
    foreign: () => foreign?.() ?? registry,
  };
  return registry;
}
