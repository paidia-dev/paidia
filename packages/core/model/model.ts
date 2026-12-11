/**
 * The model core (docs/plan.md D69, D117): an `EventTarget` that holds the reader's code, its
 * hidden parts, each output's snapshot and the state of the package and the engine. What
 * more a playground has (the language server, storage, share links, cells, marks, examples,
 * the remote's state) is a feature (`../features/`), installed with `use()` or loaded by the
 * facade (`../facade.ts`); a bundler that imports `createModel` holds the core and the
 * features it names.
 *
 * - **Nothing starts by itself.** Only `activate()`, `run()`, `act()` and the
 *   reader's own actions start an engine.
 * - **Nothing hangs.** A method that needs the package waits for `ready` and
 *   rejects with its `PlaygroundError`; a wait for the engine or a restart is a
 *   named step with a deadline.
 * - **Positions are the reader's.** Every range that crosses this API is a
 *   `CodeRange` (../code-range.ts); items keep the package's document positions
 *   and a snapshot records `firstLine`.
 * - **Stale and live.** A snapshot is stale when the document it came from
 *   (setup, prelude and code, by `documentHash`; else its `code`) differs from
 *   the playground's. It is live when it is this playground's current snapshot
 *   of its output, from a run here, and not stale: only then do its buttons act.
 * - **What runs when** (`live`, protocol section 5.1): `run` outputs on Run; `change`
 *   outputs 500 ms after the reader's edit while live; `demand` outputs once
 *   when they become live or the engine becomes ready while empty or stale.
 *
 * The editor loads on `attach()` (CodeMirror is a dynamic import, so a model
 * that never shows one never loads it). The kernel's connection (../../kernel) is the one
 * place workers start.
 *
 * The class is the public object and the wiring (D137). What it does is below, as functions over
 * one record of the model's state (`parts.ts`), each taking it first, as `me`.
 */

import { composeChain, usedDocuments } from "../../data/chain.ts";
import { documentHash, type Prefix } from "../../data/prefix.ts";
import {
  type CodeRange,
  type ItemsDetail,
  type OutputSnapshot,
  type OutputStatus,
  type RangeInput,
  type RunInfo,
  type RunResult,
  validateSnapshot,
} from "../../data/snapshot.ts";
import {
  type By,
  type CatalogView,
  type Connection,
  catalog,
  type DocumentSync,
  type EngineState,
  HOST_FEATURES_NAMED,
  open,
  QUERIES,
  QUERY_NOTIFICATIONS,
  type QueryMethod,
  type QueryNotification,
  type RunLimits,
  settings,
  siteSettings,
  type Why,
  type WhyDocument,
} from "../../kernel/index.ts";
import {
  applyItems,
  type Item,
  isLocaleTag,
  KINDS,
  type OutputDecl,
  PlaygroundError,
  PROTOCOL_VERSION,
  type ProduceParams,
  type Range,
  type Role,
  releasedRefs,
} from "../../protocol/index.ts";
import { CELL, type Cell, cellsOf } from "../cells.ts";
import { applyTextChanges, diffText, type TextChange } from "../changes.ts";
import {
  codeRangeOf,
  type DocumentLayout,
  firstLineOf,
  resolveRange,
  toCodeRange as toCode,
  toDocumentRange,
} from "../code-range.ts";
import type { EditorAdapter, EditorFactory, Keymap } from "../editor.ts";
import type { Playground } from "../facade.ts";
import type {} from "../features/input.ts";
import type { Highlighter, Token } from "../highlight.ts";
import type { Provenance } from "../storage.ts";
import { createStore, type Selection, type Store } from "../store.ts";
import type {
  CodeChange,
  DocumentContribution,
  DocumentPart,
  Feature,
  FeatureApis,
  FeatureHost,
  Link,
  Slice,
} from "./feature.ts";
import {
  BUILTIN,
  type BuiltinFeature,
  type BuiltinHost,
  type ComposedDocument,
  type EngineClient,
  type Internals,
  reachesRemote,
  type StoredSource,
} from "./internals.ts";
import type { Parts } from "./parts.ts";
import { trackSince } from "./since.ts";
import type {
  EditorRung,
  LanguageInfo,
  Live,
  LoadMode,
  ModelSnapshot,
  Phase,
  PlaygroundEventMap,
  PlaygroundOptions,
  PlaygroundState,
  Run,
  RunOptions,
} from "./types.ts";

/** The built-in features a model may load by name: the facade passes them, `createModel()` has none (D117). */
export type FeatureLoaders = {
  [N in keyof FeatureApis]?: (
    model: Model,
    options: PlaygroundOptions,
  ) => Promise<BuiltinFeature<FeatureApis[N]>>;
};

/** How long after a dependency's last change an editor that shows it is updated; a run waits for it. */
const _USES_QUIET_MS = 300;

let nextId = 0;

/** A model's features: the loaders, what is installed, what follows the engine. */
export class HostsState {
  // Features (D117).
  readonly loaders: FeatureLoaders | undefined;
  readonly features = new Map<string, unknown>();
  readonly loading = new Map<string, Promise<unknown>>();
  readonly disposers: (() => void)[] = [];
  /** What follows the engine and the editor: the language server's session. */
  readonly clients = new Set<EngineClient>();

  constructor(loaders: FeatureLoaders | undefined) {
    this.loaders = loaders;
  }
}

/** A model's observable state: the store, the last state computed, the features' slices. */
export class SnapshotState {
  store!: Store<CoreSnapshot>;
  everActive = false;
  current: PlaygroundState;
  lastSeen = "";
  /** The keys the built-in features own, and each one's derived part. */
  readonly slices: Record<string, unknown> = {};
  readonly derived = new Set<() => object>();
  readonly ext: Record<string, object> = {};
  readonly extDerive = new Map<string, () => object>();

  constructor() {
    this.current = {
      package: "loading",
      editor: "none",
      engine: "idle",
      server: "off",
      running: [],
      stale: [],
    };
  }
}

/** What the core builds into the snapshot while cells and marks are still its own (D117). */
type CoreSnapshot = ModelSnapshot;

/** A model's editor: the host element, the adapter, the highlighter. */
export class AttachState {
  // The editor.
  host: HTMLElement | undefined;
  editor: EditorAdapter | undefined;
  /** The site's own editor (`attach(host, { editor })`), else the built-in CodeMirror one. */
  adapter: EditorFactory | undefined;
  /** The editor made is the `plain` rung's field (D120), not CodeMirror: a change of rung between them makes it again. */
  editorPlain = false;
  editorMaking: Promise<void> | undefined;
  /** The highlighter of the package being used, once its chunk, grammar and patterns are there (D112, D121). */
  highlighter: Highlighter | undefined;
  highlighting: Promise<Highlighter> | undefined;
  /** The package `highlighting` is for: a package's grammar source is one function for its entry. */
  highlightingFor: unknown;
  focusQueued: (FocusOptions & { at?: "start" | "end" }) | undefined;
  stopWaiting: (() => void) | undefined;
}

/** A model's outputs: each one's snapshot, the runs under way, what follows the code. */
export class OutputsState {
  readonly outs = new Map<string, OutState>();
  readonly controllers = new Map<string, AbortController>();
  readonly follows = new Map<string, number>();
  live: Live;
  // Timers.
  changeTimer: ReturnType<typeof setTimeout> | undefined;
  running = new Set<string>();
  serial = 0;
  readonly autoTried = new Map<string, string>();

  constructor(options: PlaygroundOptions) {
    this.live = options.live ?? "shown";
  }
}

/** What a model keeps per output. */
interface OutState {
  items: Item[];
  status: OutputStatus;
  error?: { code: string; message: string; step?: string; ms?: number };
  run?: RunInfo;
  code?: string;
  firstLine?: number;
  documentHash?: string;
  /** The items came from `seed()`: their `ref`s belong to another session. */
  seeded: boolean;
  /** The step a worker announced, while running. */
  step?: string;
  startedAt?: number;
}

const DEBOUNCE_MS = 500;

let nextRun = 0;

/** The parts of a `PlaygroundError` an output's snapshot keeps. */
function errorOf(error: unknown): NonNullable<OutState["error"]> {
  const e = asError(error);
  return {
    code: e.code,
    message: e.message,
    ...(e.step === undefined ? {} : { step: e.step }),
    ...(e.ms === undefined ? {} : { ms: e.ms }),
  };
}

/** The run inputs an output declares, from what the caller gave (D84); the rest are left out. */
function inputsOf(
  decl: OutputDecl,
  given: RunOptions,
): Pick<ProduceParams, "stdin" | "argv" | "options"> {
  const options = Object.fromEntries(
    Object.entries(given.options ?? {}).filter(([id]) => decl.options?.some((o) => o.id === id)),
  );
  return {
    ...(given.stdin !== undefined && decl.takes?.includes("stdin") ? { stdin: given.stdin } : {}),
    ...(given.argv !== undefined && decl.takes?.includes("argv") ? { argv: [...given.argv] } : {}),
    ...(Object.keys(options).length > 0 ? { options } : {}),
  };
}

/**
 * Gives a run's promise its handle: `id`, `cancel()`, and an async iterator
 * over the `playground-items` batches of that run. Batches are kept from the
 * start, so an iteration that begins late still sees them; once the run has
 * settled and nobody iterates, only each output's last one is kept.
 */
function runHandle(
  pg: EventTarget,
  id: string,
  result: Promise<RunResult>,
  cancel: () => void,
): Run {
  const batches: ItemsDetail[] = [];
  let iterated = false;
  let settled = false;
  let failure: { error: unknown } | undefined;
  let wake: (() => void) | undefined;
  const heard = (event: Event) => {
    const detail = (event as CustomEvent<ItemsDetail>).detail;
    if (detail.run?.id !== id) return;
    batches.push(detail);
    wake?.();
  };
  pg.addEventListener("playground-items", heard);
  const done = (error?: { error: unknown }) => {
    settled = true;
    failure = error;
    pg.removeEventListener("playground-items", heard);
    if (!iterated) {
      const last = new Map<string, ItemsDetail>();
      for (const b of batches) last.set(b.output, b);
      batches.splice(0, batches.length, ...last.values());
    }
    wake?.();
  };
  result.then(
    () => done(),
    (error: unknown) => done({ error }),
  );
  const handle = Object.assign(result, {
    id,
    cancel,
    [Symbol.asyncIterator](): AsyncIterator<ItemsDetail> {
      iterated = true;
      return {
        async next(): Promise<IteratorResult<ItemsDetail>> {
          for (;;) {
            const batch = batches.shift();
            if (batch) return { value: batch, done: false };
            if (settled) {
              if (failure) {
                const { error } = failure;
                failure = undefined;
                throw error;
              }
              return { value: undefined, done: true };
            }
            await new Promise<void>((resolve) => {
              wake = resolve;
            });
            wake = undefined;
          }
        },
        async return(): Promise<IteratorResult<ItemsDetail>> {
          batches.length = 0;
          return { value: undefined, done: true };
        },
      };
    },
  });
  return handle as Run;
}

/** A model's document: the code and its hidden parts, who wrote it, what features add to it. */
export class DocumentState {
  readonly original: string;
  code: string;
  setup: string | undefined;
  prelude: string | undefined;
  tests: string | undefined;
  // The page's cells: this one is found by its id, and what it builds on is the `cells` feature's (D92, D117).
  offCell: (() => void) | undefined;
  declared: (Playground | string)[];
  /** The host wrote the code: a stored or shared program never replaces it. */
  hostOwned = false;
  /** Who wrote the code (D105), and how many times that changed: a consent is for one stretch. */
  provenance: Provenance = "page";
  /** When (`performance.now()`) the composed text or its provenance last changed: a press before it admits nothing (D115). */
  since = 0;
  textKey = "";
  /** The composed text as of the last change and the one before it: the reader's typing carries the admission from one to the other. */
  composed = "";
  lastTyped = false;
  /** Stored or shared code is looked up: the editor waits for it. */
  loaded!: Promise<void>;
  nextBy: "host" | undefined;
  readonly codeListeners = new Set<(change: CodeChange) => void>();
  readonly contributions = new Set<() => DocumentContribution>();
  /** Where code may come from at the start: a share link, a store. */
  readonly sources = new Set<StoredSource>();
  edited = false;
  noted = false;

  constructor(options: PlaygroundOptions) {
    this.original = options.code ?? "";
    this.code = this.original;
    this.setup = options.setup;
    this.prelude = options.prelude;
    this.tests = options.tests;
    this.declared = [...(options.dependsOn ?? [])];
  }
}

/** The engine's side of a model: its connection and where that is being placed, the language server's state. */
export class SessionState {
  /** The kernel's connection to the engine (D111): admission happens inside it. */
  conn: Connection | undefined;
  /** The connection is moving to the engine the code's provenance calls for (D105). */
  placing: Promise<void> | undefined;
  packageError: PlaygroundError | undefined;
  engineError: PlaygroundError | undefined;
  offEngine: (() => void) | undefined;
  ready!: Promise<void>;
  // The language server.
  /** Whether the language server's worker is wanted (D113): once it is, always. */
  serverWanted = false;
  /** `activate()` was called: the model's queries need the server. */
  activated = false;
  serverState: "off" | "starting" | "ready" | "failed" = "off";
  /** The document with no session (below the `full` rung): its version, and the text the worker last heard. */
  headless: { version: number; text: string } | undefined;
}

/** The limit for a step of starting the engine, which each progress report starts again. */
const START_STEP_MS = 60_000;

function asError(error: unknown): PlaygroundError {
  if (error instanceof PlaygroundError) return error;
  return new PlaygroundError(
    "worker-failed",
    error instanceof Error ? error.message : String(error),
    {},
    { cause: error },
  );
}

// ---- the package and the engine

/** A connection to the package's engine for this playground's document and provenance. */
function openConnection(me: Parts, follows?: Connection): Promise<Connection> {
  const o = me.options;
  const id = me.id;
  return open(o.language, {
    ...(o.base === undefined ? {} : { base: o.base }),
    ...(o.scope === undefined ? {} : { scope: o.scope }),
    ...(connectionOptions(me) ?? (o.remote === undefined ? {} : { remote: o.remote })),
    trust: trust(me),
    uri: (manifest) => `playground:///${id}/main${manifest.extensions[0] ?? ""}`,
    ...(follows ? { follows } : {}),
  });
}

/**
 * Connects to the engine the code's provenance calls for: foreign code runs at the default
 * sandbox in an engine of its own whenever the page's sandbox lowers anything (D105), and
 * never meets the page's engine. `from` is the connection being left: its consents carry over.
 */
async function connectEngine(me: Parts, from?: Connection): Promise<void> {
  // The features the page's options name are in before the first connection opens (the remote).
  // (One turn first: a facade names them right after the constructor.)
  if (!from) await Promise.resolve().then(() => installed(me));
  let conn = from ?? (await openConnection(me));
  while (!me.disposed && (conn === from || !conn.suits(trust(me)))) {
    const next = await openConnection(me, conn);
    if (conn !== from) conn.close();
    conn = next;
  }
  if (me.disposed) {
    if (conn !== from) conn.close();
    return;
  }
  bind(me, conn);
}

/** What a feature insists on in the connection's options (an unknown remote is "off"). */
function connectionOptions(me: Parts): { remote?: string } | undefined {
  for (const client of me.hosts.clients) {
    const options = client.options?.();
    if (options) return options;
  }
  return undefined;
}

function bind(me: Parts, conn: Connection): void {
  me.session.conn = conn;
  // A package with a worker on the site's remote needs the feature that asks the reader first.
  if (conn.remote !== undefined && me.hosts.loaders && !me.hosts.features.has("remote"))
    void me.model.loadFeature("remote").catch(() => undefined);
  // An output that asks the reader for input up front gets its fields' feature (D91).
  if (
    me.options.inputs &&
    me.hosts.loaders &&
    !me.hosts.features.has("input") &&
    conn.manifest.outputs.some((o) => o.takes?.length || o.options?.length)
  )
    void me.model.loadFeature("input").catch(() => undefined);
  for (const client of me.hosts.clients) client.bind?.(conn);
  me.session.offEngine = conn.onState((s) => engineChanged(me, conn, s));
  engineChanged(me, conn, conn.state);
}

/** Moves the code to the engine its provenance calls for, when that changed. */
function placeEngine(me: Parts): void {
  const current = me.session.conn;
  if (!current || me.disposed || me.session.placing || current.suits(trust(me))) return;
  me.session.offEngine?.call(me.model);
  me.session.offEngine = undefined;
  dropConnection(me);
  current.close();
  const placing = connectEngine(me, current).catch(() => {});
  me.session.placing = placing;
  void placing.then(() => {
    if (me.session.placing === placing) me.session.placing = undefined;
    // The provenance moved again while the connection opened.
    placeEngine(me);
  });
}

/** The connection, once no move to another engine is under way. */
async function placed(me: Parts): Promise<Connection> {
  while (me.session.placing) await me.session.placing;
  return me.session.conn as Connection;
}

/** The engine's connection is gone: a new activation makes a new one. */
function dropConnection(me: Parts): void {
  me.session.headless = undefined;
  for (const client of me.hosts.clients) client.dropped?.();
}

function engineChanged(me: Parts, conn: Connection, s: EngineState): void {
  if (me.disposed) return;
  if (s.kind === "restarting") me.session.engineError = asError(new Error(s.reason));
  if (s.kind === "failed") me.session.engineError = asError(conn.failure ?? new Error(s.reason));
  if (s.kind === "ready" || s.kind === "idle") {
    if (s.kind === "idle") me.session.engineError = undefined;
  }
  if (s.kind !== "ready") {
    me.session.serverState = s.kind === "restarting" ? "starting" : "off";
    if (s.kind === "idle") {
      // The engine stopped: the connection is gone, a new activation makes a new one.
      dropConnection(me);
    }
  } else {
    void connect(me, conn).catch(() => {});
    queueMicrotask(() => produceDue(me));
  }
  refresh(me);
}

function language(me: Parts): LanguageInfo | undefined {
  const conn = me.session.conn;
  if (!conn) return undefined;
  return {
    id: conn.manifest.id,
    name: conn.manifest.name,
    aliases: conn.manifest.aliases,
    outputs: conn.manifest.outputs,
    download: conn.downloadOf(roles(me)).bytes,
    license: conn.manifest.license,
    foreign: conn.packageProvenance === "foreign",
  };
}

function computeState(me: Parts): PlaygroundState {
  const l = me.session.conn;
  const engine = l?.state;
  const hasServer = l ? hasLanguageServer(me, l) : true;
  const kind = engine?.kind ?? "idle";
  const server: PlaygroundState["server"] = !l
    ? "off"
    : !hasServer
      ? "none"
      : kind === "failed"
        ? "failed"
        : kind === "ready"
          ? me.session.serverState
          : me.session.serverState === "starting" && kind === "restarting"
            ? "starting"
            : "off";
  const staleIds = [...me.outputs.outs.keys()].filter((id) => isStaleOut(me, id));
  const owned = [...me.hosts.clients].map((c) => c.state?.(l));
  const error =
    me.session.packageError ?? owned.find((o) => o?.error)?.error ?? me.session.engineError;
  const remote = owned.find((o) => o?.remote)?.remote;
  const variant =
    engine?.kind === "ready" && l
      ? ({
          runtime: l.download.runtime.includes("js") ? "js" : "wasm",
          ...(engine.fallbackInfo ? { fallback: engine.fallbackInfo } : {}),
        } as const)
      : undefined;
  return {
    package: me.session.packageError ? "failed" : l ? "loaded" : "loading",
    editor: me.attach.editor ? "ready" : "none",
    engine: kind,
    server,
    ...(engine?.kind === "loading"
      ? { progress: { loaded: engine.loaded, total: engine.total } }
      : {}),
    ...(variant ? { variant } : {}),
    running: [...me.outputs.running],
    stale: staleIds,
    ...(error ? { error } : {}),
    ...(remote ? { remote } : {}),
  };
}

/** Recomputes the state; tells the listeners and, if the state changed, the `playground-state` listeners. */
function refresh(me: Parts): void {
  const next = computeState(me);
  const seen = JSON.stringify(next, (_k, v: unknown) =>
    v instanceof PlaygroundError ? v.toJSON() : v,
  );
  const changed = seen !== me.state.lastSeen;
  me.state.lastSeen = seen;
  me.state.current = next;
  publish(me);
  if (changed) fire(me, "playground-state", next);
}

/** Tells the listeners something besides the state changed. */
function touched(me: Parts): void {
  trackText(me);
  refresh(me);
}

function fire(me: Parts, type: keyof PlaygroundEventMap, detail: unknown): void {
  me.model.dispatchEvent(new CustomEvent(type, { detail }));
}

function phase(me: Parts): Phase {
  if (me.disposed) return "ended";
  if (me.outputs.running.size > 0) return "running";
  if (me.state.current.engine !== "idle") {
    me.state.everActive = true;
    return "active";
  }
  if (me.state.everActive) return "ended";
  return me.attach.host || me.attach.editor ? "mounted" : "static";
}

function buildSnapshot(me: Parts): Omit<CoreSnapshot, "version"> {
  const ids = new Set<string>([...me.model.outputs.map((o) => o.id), ...me.outputs.outs.keys()]);
  const outputs: Record<string, OutputSnapshot> = {};
  const progress: Record<string, { step?: string; since?: number }> = {};
  for (const id of ids) {
    outputs[id] = snapshotOf(me, id);
    if (me.outputs.running.has(id)) progress[id] = me.model.progressOf(id);
  }
  return {
    phase: phase(me),
    code: me.model.code,
    provenance: me.document.provenance,
    setup: me.document.setup,
    prelude: me.document.prelude,
    tests: me.document.tests,
    state: me.state.current,
    outputs,
    progress,
    selection: me.model.selection,
    language: me.model.language,
    readOnly: readOnly(me),
    keymap: me.options.keymap,
    examples: me.session.conn?.manifest.examples.length ?? 0,
    ...sliced(me),
  };
}

/** What the features own: their stored keys, then what each derives now. */
function sliced(me: Parts): Record<string, unknown> {
  const keys: Record<string, unknown> = { ...me.state.slices };
  for (const derive of me.state.derived) Object.assign(keys, derive());
  const ext = Object.entries(me.state.ext);
  if (ext.length > 0)
    keys["ext"] = Object.fromEntries(
      ext.map(([name, stored]) => [name, { ...stored, ...me.state.extDerive.get(name)?.() }]),
    );
  return keys;
}

/** Commits the model's parts as a snapshot, and notifies once per microtask. */
function publish(me: Parts): void {
  me.state.store.commit(buildSnapshot(me));
  // A change the snapshot does not carry (`label`, `readOnly`) still tells the listeners.
  me.state.store.touch();
}

/**
 * The composed document's provenance: its most foreign part (D109 row 8, D115). The cells it
 * builds on count, so a page cell that builds on a link's code runs where that code does.
 */
function trust(me: Parts): Provenance {
  if (me.document.provenance === "foreign") return "foreign";
  // A part that does not say who wrote it is foreign (D117).
  for (const part of contributed(me).before)
    if (part.provenance === undefined || part.provenance === "foreign") return "foreign";
  return me.document.provenance;
}

/** When the composed text, or what it builds on, last changed: the latest over the cells. */
function sinceNow(me: Parts): number {
  let latest = me.document.since;
  for (const part of contributed(me).before) latest = Math.max(latest, part.since ?? 0);
  return latest;
}

/**
 * Notes that the composed text or its provenance may have changed: `since` becomes now when it
 * did. Gives the text before and after, for the admission the reader's typing carries.
 */
function trackText(me: Parts): { before: string; after: string } {
  const doc = composedDocument(me);
  const key = JSON.stringify([doc.text, me.document.provenance]);
  const before = me.document.composed;
  if (key !== me.document.textKey) {
    me.document.textKey = key;
    me.document.composed = doc.text;
    me.document.since = performance.now();
  }
  return { before, after: me.document.composed };
}

/** Records who wrote the code now; the snapshot follows. */
function provenanceIs(me: Parts, provenance: Provenance): void {
  if (me.document.provenance === provenance) return;
  me.document.provenance = provenance;
  trackText(me);
  placeEngine(me);
  touched(me);
}

/** The reader typed here: foreign text stays foreign (D115), any other becomes theirs. */
function readerWrote(me: Parts): void {
  if (me.document.provenance !== "foreign") provenanceIs(me, "reader");
}

function loadText(
  me: Parts,
  text: string,
  options: { provenance?: "page" | "foreign" } = {},
): void {
  const next = String(text);
  const as = options.provenance ?? "page";
  if (as !== "page" && as !== "foreign")
    throw new TypeError(
      `loadText(text, { provenance }): "page" or "foreign", not ${JSON.stringify(as)}`,
    );
  me.document.hostOwned = true;
  // The site wrote all of it, unless it says the text is not its own, or it sets the foreign
  // text it already holds (`code = code` keeps `foreign`, D115).
  if (as === "foreign" || (me.document.provenance === "foreign" && next === me.model.code))
    provenanceIs(me, "foreign");
  else provenanceIs(me, "page");
  me.session.conn?.dropCarry();
  if (me.attach.editor) me.attach.editor.applyRemote(diffText(me.attach.editor.text(), next));
  else {
    me.document.code = next;
    documentChanged(me, "host");
  }
}

/** The hidden parts changed: an editor holds them in its document, so it is made again. */
function hidden(
  me: Parts,
  parts: { setup?: string | undefined; prelude?: string | undefined },
): void {
  if ("setup" in parts) me.document.setup = parts.setup;
  if ("prelude" in parts) me.document.prelude = parts.prelude;
  remakeEditor(me);
  refresh(me);
}

/** An editor holds the hidden parts in its document: a new one is made with the code as it is. */
function remakeEditor(me: Parts): void {
  const host = me.attach.host;
  if (me.attach.editor && host) {
    me.document.code = me.attach.editor.text();
    me.model.detach();
    void me.model.attach(host);
  }
}

function documentLayout(me: Parts): DocumentLayout {
  return {
    setup: me.document.setup?.replace(/\n$/, ""),
    prelude: me.document.prelude?.replace(/\n$/, ""),
    terminator: me.session.conn?.manifest.document?.terminator,
    usesLines: composedDocument(me).usesLines,
    code: me.model.code,
  };
}

/**
 * What the document is made of: the parts features put before the reader's own (the cells it
 * builds on), each with who wrote it, and the error that keeps them from joining.
 */
function contributed(me: Parts): { before: DocumentPart[]; error?: PlaygroundError } {
  const before: DocumentPart[] = [];
  let error: PlaygroundError | undefined;
  for (const contribute of me.document.contributions) {
    const given = contribute();
    before.push(...given.before);
    error ??= given.error;
  }
  return { before, ...(error ? { error } : {}) };
}

/** The parts in order, the reader's own last, as the composition reads them. */
function composable(
  me: Parts,
): { setup: string | undefined; prelude: string | undefined; code: string }[] {
  return [
    ...contributed(me).before,
    { setup: me.document.setup, prelude: me.document.prelude, code: me.document.code },
  ].map((p) => ({ setup: p.setup, prelude: p.prelude, code: p.code }));
}

function composedDocument(me: Parts): ComposedDocument {
  const composed = composeChain(composable(me), me.session.conn?.manifest);
  return { ...composed, hash: documentHash(composed.text) };
}

/** What an editor holds before the code: the used cells' documents, the setup and the prelude (D49, D92). */
function editorPrefix(me: Parts): Prefix | undefined {
  const uses = usedDocuments(composable(me), me.session.conn?.manifest);
  if (!me.document.setup && !me.document.prelude && uses.length === 0) return undefined;
  const terminator = me.session.conn?.manifest.document?.terminator;
  return {
    ...(uses.length > 0 ? { uses } : {}),
    ...(me.document.setup ? { setup: me.document.setup.replace(/\n$/, "") } : {}),
    ...(me.document.prelude ? { prelude: me.document.prelude.replace(/\n$/, "") } : {}),
    ...(terminator ? { terminator } : {}),
  };
}

/** The code changed with no editor to report it: a call of the site's, or a remote source's. */
function documentChanged(me: Parts, by: "host" | "remote"): void {
  codeIs(me, me.document.code, by, "model");
  touched(me);
  void syncHeadless(me).catch(() => {});
}

function applyChanges(
  me: Parts,
  changes: readonly TextChange[],
  options: { as?: "host" | "reader" } = {},
): void {
  if (options.as === "reader") {
    // A server's edit or the site's call for the reader: not typing, so no admission follows it.
    readerWrote(me);
    me.session.conn?.dropCarry();
    me.document.nextBy = "host";
    if (me.attach.editor) me.attach.editor.applyLocal(changes);
    else {
      const before = me.document.code;
      me.document.code = applyTextChanges(before, changes);
      localChange(me, [...changes], me.document.code, "host");
    }
    me.document.nextBy = undefined;
    return;
  }
  me.document.hostOwned = true;
  // A remote change is somebody else's text in the code (D105).
  if (changes.length > 0) {
    provenanceIs(me, "foreign");
    me.session.conn?.dropCarry();
  }
  if (me.attach.editor) me.attach.editor.applyRemote(changes);
  else {
    me.document.code = applyTextChanges(me.document.code, changes);
    documentChanged(me, "remote");
  }
}

async function insertText(
  me: Parts,
  text: string,
  options: { at?: "cursor" | "end" } = {},
): Promise<boolean> {
  const editor = await needEditor(me);
  me.document.nextBy = "host";
  try {
    return editor.insert(String(text), options.at ?? "end");
  } finally {
    me.document.nextBy = undefined;
  }
}

/** A change the reader (or `insertText`) made: storage, the live outputs, `start`, the event. */
function localChange(me: Parts, changes: TextChange[], code: string, by: "reader" | "host"): void {
  fire(me, "playground-change", { changes, code, by });
}

/** The editor's callback after every update that changed the code. */
function codeChanged(me: Parts, code: string, remote: boolean): void {
  me.document.code = code;
  const typed = me.document.lastTyped && me.document.nextBy !== "host";
  me.document.lastTyped = false;
  const { before, after } = trackText(me);
  if (!remote) {
    me.document.edited = true;
    // The reader's own typing, pasting or fix makes the code theirs, unless it is foreign: a
    // foreign document stays foreign through edits (D115). Typing after their first press
    // carries the admission to the new text; any other edit stops it. The site's
    // `insertText()` does not make the code theirs (D105).
    if (me.document.nextBy !== "host") readerWrote(me);
    if (typed) me.session.conn?.carry(before, after);
    else me.session.conn?.dropCarry();
    codeIs(me, code, me.document.nextBy === "host" ? "host" : "reader", "editor");
    if (me.options.start === "edit" && me.session.conn?.state.kind === "idle")
      void me.model.activate().catch(() => {});
    scheduleLive(me);
  }
  touched(me);
}

function scheduleLive(me: Parts): void {
  const l = me.session.conn;
  if (l?.state.kind !== "ready") return;
  clearTimeout(me.outputs.changeTimer);
  me.outputs.changeTimer = setTimeout(() => {
    const due = l.manifest.outputs.filter(
      (o) => o.triggers.includes("change") && isLiveOutput(me, o.id),
    );
    for (const o of due) void produce(me, o.id, "auto", "change").catch(() => {});
  }, DEBOUNCE_MS);
}

// ---- stored and shared code

/**
 * Looks up the code the page's share link and the store hold (the `share` and `storage`
 * features) and takes it unless the host wrote or the reader edited; `force`: only the store
 * is asked, and what it holds replaces the code whatever happened. True if there was some.
 * A read-only playground takes none: its code is the site's text (D117).
 */
async function loadStored(me: Parts, force = false): Promise<boolean> {
  const options = me.options;
  try {
    await me.session.ready;
  } catch {
    return false;
  }
  await installed(me);
  const l = me.session.conn;
  // Disposed before the package was in: nothing to look up.
  if (!l) return false;
  const names = new Set([options.language, l.manifest.id, ...l.manifest.aliases]);
  let found: { text: string; provenance: Provenance; input?: unknown } | undefined;
  for (const source of [...me.document.sources].sort((a, b) => a.rank - b.rank)) {
    found = await source.lookup(names, force);
    if (found) break;
  }
  if (!found || me.disposed) return false;
  if (readOnly(me)) {
    ignored(me);
    return false;
  }
  if (!force && (me.document.hostOwned || me.document.edited)) return true;
  provenanceIs(me, found.provenance);
  me.session.conn?.dropCarry();
  me.document.code = found.text;
  if (me.attach.editor) me.attach.editor.applyRemote(diffText(me.attach.editor.text(), found.text));
  // The reader's input that came with it (D91).
  me.model.installed("input")?.take(found.input);
  touched(me);
  return true;
}

/** Says once that `share` and `storage` are ignored because the playground is read-only (D117). */
function ignored(me: Parts): void {
  if (me.document.noted) return;
  me.document.noted = true;
  console.info(
    "paidia: a read-only playground ignores `share` and `storage`: it always shows the site's text",
  );
}

function follow(me: Parts, output: string): () => void {
  me.outputs.follows.set(output, (me.outputs.follows.get(output) ?? 0) + 1);
  queueMicrotask(() => produceDue(me));
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    const left = (me.outputs.follows.get(output) ?? 1) - 1;
    if (left > 0) me.outputs.follows.set(output, left);
    else me.outputs.follows.delete(output);
  };
}

function isLiveOutput(me: Parts, id: string): boolean {
  if (me.outputs.follows.has(id)) return true;
  const live = me.outputs.live;
  if (live === "all") return true;
  if (live === "none" || live === "shown") return false;
  return live.includes(id);
}

/** Produces the live `change` and `demand` outputs that are empty or stale, once the engine is ready. */
function produceDue(me: Parts): void {
  const l = me.session.conn;
  if (!l || me.disposed || l.state.kind !== "ready") return;
  for (const o of l.manifest.outputs) {
    if (!o.triggers.includes("change") && !o.triggers.includes("demand")) continue;
    if (!isLiveOutput(me, o.id) || me.outputs.running.has(o.id)) continue;
    if (me.outputs.autoTried.get(o.id) === composedDocument(me).hash && !isStaleOut(me, o.id))
      continue;
    const out = me.outputs.outs.get(o.id);
    const empty = !out || (out.items.length === 0 && out.status === "idle");
    if (!empty && !isStaleOut(me, o.id)) continue;
    me.outputs.autoTried.set(o.id, composedDocument(me).hash);
    void produce(me, o.id, "auto", o.triggers.includes("change") ? "change" : "demand").catch(
      () => {},
    );
  }
}

function staleness(me: Parts, out: OutState | undefined): boolean {
  if (!out) return false;
  if (out.documentHash !== undefined) return out.documentHash !== composedDocument(me).hash;
  return out.code !== undefined && out.code !== me.model.code;
}

function isStaleOut(me: Parts, id: string): boolean {
  const o = me.outputs.outs.get(id);
  if (!o || (o.items.length === 0 && o.status === "idle")) return false;
  return staleness(me, o);
}

function snapshotOf(me: Parts, id: string): OutputSnapshot {
  const o = me.outputs.outs.get(id);
  return {
    snapshot: 1,
    output: id,
    language: me.session.conn?.manifest.id ?? me.options.language,
    items: o ? [...o.items] : [],
    status: o?.status ?? "idle",
    ...(o?.code === undefined ? {} : { code: o.code }),
    ...(o?.firstLine === undefined ? {} : { firstLine: o.firstLine }),
    ...(o?.documentHash === undefined ? {} : { documentHash: o.documentHash }),
    ...(o?.error === undefined ? {} : { error: o.error }),
  };
}

function isStale(me: Parts, snapshot: OutputSnapshot | ItemsDetail): boolean {
  if (snapshot.items.length === 0 && snapshot.status === "idle") return false;
  if (snapshot.documentHash !== undefined)
    return snapshot.documentHash !== composedDocument(me).hash;
  return snapshot.code !== undefined && snapshot.code !== me.model.code;
}

function isLive(me: Parts, snapshot: string | OutputSnapshot | ItemsDetail): boolean {
  if (typeof snapshot === "string") {
    const o = me.outputs.outs.get(snapshot);
    return !!o?.run && !o.seeded && !staleness(me, o);
  }
  if (!("run" in snapshot) || !snapshot.run) return false;
  const o = me.outputs.outs.get(snapshot.output);
  return !!o && !o.seeded && o.run?.id === snapshot.run.id && !staleness(me, o);
}

function emit(me: Parts, id: string, final: boolean): void {
  const o = me.outputs.outs.get(id);
  if (!o?.run) return;
  fire(me, "playground-items", {
    ...snapshotOf(me, id),
    run: o.run,
    final,
  } satisfies ItemsDetail);
}

/** Shows items for an output: `replace` them, or apply them as ops. */
function show(me: Parts, id: string, next: Item[], replace: boolean): void {
  const o = me.outputs.outs.get(id) as OutState;
  const before = o.items;
  const after = replace ? next : applyItems(before, next);
  me.session.conn?.release(releasedRefs(o.seeded ? [] : before, after));
  o.items = after;
}

function seed(me: Parts, given: OutputSnapshot | readonly OutputSnapshot[]): void {
  const list = Array.isArray(given) ? given : [given];
  void me.session.ready.then(
    () => {
      const manifest = (me.session.conn as Connection).manifest;
      for (const value of list) {
        const checked = validateSnapshot(value);
        const snapshot = checked.snapshot;
        if (!snapshot) continue;
        let id = snapshot.output;
        if (manifest.retired?.includes(id)) continue;
        if (!manifest.outputs.some((o) => o.id === id)) {
          const renamed = manifest.outputs.find((o) => o.replaces?.includes(id));
          if (!renamed) continue;
          id = renamed.id;
        }
        if (me.outputs.running.has(id)) continue;
        me.outputs.outs.set(id, {
          items: snapshot.items.filter((i) => i.op !== "clear"),
          status: snapshot.status === "running" ? "idle" : snapshot.status,
          ...(snapshot.error ? { error: snapshot.error } : {}),
          ...(snapshot.code === undefined ? {} : { code: snapshot.code }),
          ...(snapshot.firstLine === undefined ? {} : { firstLine: snapshot.firstLine }),
          ...(snapshot.documentHash === undefined ? {} : { documentHash: snapshot.documentHash }),
          seeded: true,
        });
      }
      touched(me);
    },
    () => {},
  );
}

// ---- running

/** A feature holds this run, or output that follows the code, back (the remote, until the reader agrees). */
function holds(
  me: Parts,
  conn: Connection,
  kind: "reader" | "host" | "auto",
  by: By | "auto",
  check = false,
): boolean {
  let held = false;
  for (const client of me.hosts.clients) if (client.held?.(conn, kind, by, check)) held = true;
  // No feature to ask the reader: an output that follows the code never starts a remote.
  return (
    held || (kind === "auto" && reachesRemote(conn, "outputs") && !me.hosts.features.has("remote"))
  );
}

/**
 * The engine, ready: started through the connection for `role` (a run is admitted there,
 * D105), each step timed by `limit`.
 */
async function engineReady(
  me: Parts,
  limit: number,
  signal: AbortSignal,
  role: "run" | "action" | "lsp",
  by: By | "auto",
): Promise<Connection> {
  await me.session.ready;
  const l = await placed(me);
  // Nothing is sent to a remote before the reader agrees, and an unknown remote is an error (D93).
  await installed(me);
  for (const client of me.hosts.clients) {
    const refused = client.refuse?.(l);
    if (refused) throw refused;
  }
  // Without the feature that asks the reader, nothing is sent to a remote.
  if (reachesRemote(l, "outputs") && !me.hosts.features.has("remote"))
    throw new PlaygroundError(
      "remote-consent",
      `${l.manifest.name} runs on the site's remote, and this model has no \`remote\` feature to ask the reader`,
    );
  const engine = l;
  const stepName = (s: EngineState): string =>
    s.kind === "loading"
      ? `downloading ${l.manifest.name}`
      : s.kind === "restarting"
        ? "restarting the engine"
        : "starting the engine";
  await new Promise<void>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (fn: () => void) => {
      clearTimeout(timer);
      off();
      signal.removeEventListener("abort", onAbort);
      fn();
    };
    const arm = (step: string) => {
      clearTimeout(timer);
      timer = setTimeout(
        () =>
          done(() =>
            reject(
              new PlaygroundError("timeout", `${step} took longer than ${limit} ms`, {
                step,
                ms: limit,
              }),
            ),
          ),
        limit,
      );
    };
    const onAbort = () => done(() => reject(new DOMException("cancelled", "AbortError")));
    const off = engine.onState((s) => {
      if (s.kind === "ready") done(resolve);
      else if (s.kind === "failed")
        done(() => reject(asError(engine.failure ?? new Error(s.reason))));
      else arm(stepName(s));
    });
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) return onAbort();
    const s = engine.state;
    if (s.kind === "ready") return done(resolve);
    arm(stepName(s));
    if (s.kind === "idle" || s.kind === "failed")
      engine.start(role, makeWhy(me, by), { roles: roles(me) }).then(
        () => {
          if (engine.state.kind === "ready") done(resolve);
        },
        (error: unknown) => done(() => reject(asError(error))),
      );
  });
  return l;
}

/**
 * Whether the language server's worker is wanted (D113, D114): at the `full` rung, once an
 * attached element or an editor wants it, or `activate()` was called (the model's queries
 * need it); from then on always. A model with none of these runs on the `outputs` worker
 * alone, and the host's `initialize` and the document go to it (`initialized`, `syncHeadless`).
 */
function wantsServer(me: Parts): boolean {
  me.session.serverWanted ||=
    editorRung(me) === "full" &&
    (me.session.activated || me.attach.host !== undefined || me.attach.editor !== undefined);
  return me.session.serverWanted;
}

/** The workers' roles this playground needs: Run's, and the language server's when wanted. */
function roles(me: Parts): Role[] {
  const l = me.session.conn;
  return wantsServer(me) && !(l && serverHeld(me, l)) ? ["outputs", "lsp"] : ["outputs"];
}

/**
 * The language server's worker is on the site's remote and the reader has not agreed, or no
 * feature can ask them (D125): nothing they type goes there, so the server starts with the
 * press that agrees, and until then the editor has none (no diagnostics), while the other
 * roles run.
 */
function serverHeld(me: Parts, l: Connection): boolean {
  return reachesRemote(l, "lsp") && !(l.consented && me.hosts.features.has("remote"));
}

/** The `full` rung (D114): the editor has the language server, and so does a model without one. */
function editorRung(me: Parts): EditorRung {
  return me.options.editor ?? "full";
}

/** Whether this playground has a language server: the `full` rung, and a worker that serves `lsp`. */
function hasLanguageServer(me: Parts, l: Connection): boolean {
  return (
    editorRung(me) === "full" &&
    l.manifest.workers.some((w) => w.serves.includes("lsp")) &&
    !serverHeld(me, l)
  );
}

/**
 * The engine is ready and the language server wanted: loads the `lsp` feature if the model
 * has a loader for it, then the features that follow the engine connect (the session, D113).
 */
async function connect(me: Parts, l: Connection): Promise<void> {
  if (
    hasLanguageServer(me, l) &&
    wantsServer(me) &&
    !me.hosts.features.has("lsp") &&
    me.hosts.loaders?.lsp
  )
    await me.model.loadFeature("lsp").catch(() => undefined);
  // This browser runs a fallback variant: the feature says what it lacks of the first's (D94, D130).
  if (l.download.variant > 0 && me.hosts.loaders?.degradations)
    await me.model.loadFeature("degradations").catch(() => undefined);
  await Promise.all([...me.hosts.clients].map((client) => client.connect?.(l)));
}

function uri(me: Parts): string {
  return me.session.conn?.uri ?? `playground:///${me.id}/main`;
}

/**
 * The server initialized for what runs without a session (below the `full` rung, or a
 * package with no `lsp` worker): the host's `initialize` and nothing more, once per engine.
 * The worker reads the document it runs from what the page told it.
 */
function initialized(me: Parts, l: Connection): Promise<void> {
  const why = makeWhy(me, "auto");
  const locale = me.options.locale;
  return l.shared("lsp-initialized", () => {
    const made = l
      .lsp(
        {
          processId: null,
          rootUri: null,
          ...(isLocaleTag(locale) ? { locale } : {}),
          capabilities: {
            experimental: {
              playground: {
                version: PROTOCOL_VERSION,
                kinds: Object.keys(KINDS),
                features: [...HOST_FEATURES_NAMED],
              },
            },
          },
        },
        why,
        // What a run needs. A language server that did not start (its remote refused) is no
        // part of it, and one that did is told with the others.
        { roles: ["outputs"] },
      )
      .then(({ link }) => link.close());
    made.catch(() => l.unshare("lsp-initialized", made));
    return made;
  });
}

/**
 * Tells the server the document before a run. With a session the editor tells it its text
 * itself, and without an editor the model does; with none the model opens the document
 * and changes it, as the session would.
 */
async function syncHeadless(me: Parts): Promise<void> {
  const text = composedDocument(me).text;
  for (const client of me.hosts.clients) if (client.sync?.(text)) return;
  const l = me.session.conn;
  if (!l) return;
  if (l.state.kind !== "ready") return;
  await initialized(me, l);
  if (!me.session.headless) {
    me.session.headless = { version: 1, text };
    sync(me, l, {
      method: "textDocument/didOpen",
      params: {
        textDocument: {
          uri: uri(me),
          languageId: l.manifest.languageId ?? l.manifest.id,
          version: 1,
          text,
        },
      },
    });
  } else if (me.session.headless.text !== text) {
    me.session.headless.version++;
    me.session.headless.text = text;
    sync(me, l, {
      method: "textDocument/didChange",
      params: {
        textDocument: { uri: uri(me), version: me.session.headless.version },
        contentChanges: [{ text }],
      },
    });
  }
}

/**
 * Tells the worker about this document's text. Text the reader has not admitted (a foreign
 * change after their press) is not sent: the kernel refuses it, and the worker keeps the text it has (D115).
 */
function sync(me: Parts, l: Connection, message: DocumentSync): void {
  try {
    l.sync(message, makeWhy(me, "auto"));
  } catch (error) {
    if (!(error instanceof PlaygroundError && error.code === "foreign-code")) throw error;
  }
}

function closeHeadless(me: Parts): void {
  const l = me.session.conn;
  if (!me.session.headless || !l) return;
  me.session.headless = undefined;
  sync(me, l, {
    method: "textDocument/didClose",
    params: { textDocument: { uri: uri(me) } },
  });
}

/** Why the model asks its connection (D105): who asks, about the document as it is when the kernel looks. */
function makeWhy(me: Parts, by: By | "auto"): Why {
  return {
    // An output that follows the code is the site's own call: it runs what the reader admitted.
    by: by === "auto" ? "host" : by,
    get document(): WhyDocument {
      return whyDocument(me);
    },
  };
}

function whyDocument(me: Parts): WhyDocument {
  return {
    // The composed document's most foreign part decides: a cell that builds on foreign code runs that code too (D92, D115).
    provenance: trust(me),
    since: sinceNow(me),
    text: composeChain(composable(me), me.session.conn?.manifest).text,
  };
}

async function activate(me: Parts, options: { by?: By } = {}): Promise<void> {
  me.session.activated = true;
  wantsServer(me);
  await installed(me);
  // A server on the site's remote starts with the press that agrees to check the code there (D125).
  const by = options.by ?? "host";
  const held = me.session.conn;
  if (held && holds(me, held, held.reader(by) ? "reader" : "host", by, true)) return;
  const controller = new AbortController();
  const l = await engineReady(me, START_STEP_MS, controller.signal, "lsp", by).catch((e) => {
    throw asError(e);
  });
  await needEditor(me).catch(() => undefined);
  await connect(me, l);
  await Promise.all([...me.hosts.clients].map((client) => client.settled?.()));
}

function run(me: Parts, outputs?: string | readonly string[], options: RunOptions = {}): Run {
  // The old flags are gone: say so, rather than run as the site's own call (D115).
  if ((options as { by?: unknown }).by === "reader")
    throw new TypeError(
      'run(output, { by: "reader" }) is gone: pass the event that caused the call, run(output, { by: event }); a script has no reader\'s action to pass',
    );
  if ((options as { remote?: unknown }).remote !== undefined)
    throw new TypeError(
      "run(output, { remote }) is gone: the reader agrees to send code to the remote with a press on a control that names its host (pg.nameRemoteHost)",
    );
  const run: RunInfo = {
    id: `run-${++nextRun}`,
    by: "host",
    trigger: "run",
  };
  const serial = ++me.outputs.serial;
  const own = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, own.signal]) : own.signal;
  const result = runMany(me, run, outputs, { ...options, signal }, serial);
  return runHandle(me.model, run.id, result, () =>
    own.abort(new DOMException("cancelled", "AbortError")),
  );
}

async function runMany(
  me: Parts,
  run: RunInfo,
  wanted: string | readonly string[] | undefined,
  options: RunOptions,
  serial: number,
): Promise<RunResult> {
  await me.session.ready.catch((e) => {
    throw asError(e);
  });
  // The code to run is what a link or the store put in the editor, if either did (D105).
  await me.document.loaded;
  await installed(me);
  const conn = me.session.placing ? await placed(me) : (me.session.conn as Connection);
  // Foreign code waits for the reader's own Run (D105): the kernel refuses, before anything starts.
  const by = options.by ?? "host";
  conn.admit(makeWhy(me, by));
  run.by = conn.reader(by) ? "reader" : "host";
  // The reader's agreement to send the code to the site's remote (D93, D115): only a press through
  // an element that names its host carries it. A press without it is held back, and the view asks.
  if (holds(me, conn, run.by, by)) return { run, outputs: {} };
  const manifest = (me.session.conn as Connection).manifest;
  const ids =
    wanted === undefined
      ? manifest.outputs.filter((o) => o.triggers.includes("run")).map((o) => o.id)
      : typeof wanted === "string"
        ? [wanted]
        : [...wanted];
  for (const id of ids)
    if (!manifest.outputs.some((o) => o.id === id))
      throw new RangeError(`the package has no output "${id}"`);
  const result: RunResult = { run, outputs: {} };
  if (wanted === undefined && ids.length === 0) {
    // A package that only checks: Run starts its language server.
    await me.model.activate();
    return result;
  }
  const first = manifest.outputs.find((o) => o.id === ids[0]);
  run.trigger = first ? ownTrigger(first) : "run";
  const ceiling = new AbortController();
  const timer =
    me.options.runTimeout === undefined
      ? undefined
      : setTimeout(
          () =>
            ceiling.abort(
              new PlaygroundError(
                "timeout",
                `the run took longer than ${me.options.runTimeout} ms`,
                { step: "the whole run", ms: me.options.runTimeout as number },
              ),
            ),
          me.options.runTimeout,
        );
  try {
    for (const id of ids) {
      if ((serial !== me.outputs.serial && wanted === undefined) || options.signal?.aborted) {
        result.outputs[id] = { ...snapshotOf(me, id), status: "cancelled" };
        continue;
      }
      result.outputs[id] = await produce(me, id, by, undefined, { options, run, ceiling });
    }
  } finally {
    clearTimeout(timer);
  }
  return result;
}

function ownTrigger(o: OutputDecl): "run" | "change" | "demand" {
  return o.triggers.includes("run") ? "run" : o.triggers.includes("demand") ? "demand" : "change";
}

/**
 * Produces one output and settles with its snapshot, after the final event.
 * An older run of the same output is cancelled and resolves `cancelled`.
 */
async function produce(
  me: Parts,
  id: string,
  by: By | "auto",
  trigger?: "run" | "change" | "demand",
  extra: {
    options?: RunOptions;
    run?: RunInfo;
    ceiling?: AbortController;
    action?: { id: string; item: string; args?: unknown };
  } = {},
): Promise<OutputSnapshot> {
  await me.session.ready.catch((e) => {
    throw asError(e);
  });
  const l = me.session.conn as Connection;
  const decl = l.manifest.outputs.find((o) => o.id === id) as OutputDecl;
  // An output that follows the code never starts a remote by itself (D93): it waits for the reader's Run.
  if (by === "auto" && holds(me, l, "auto", "auto")) return snapshotOf(me, id);
  const kind = trigger ?? ownTrigger(decl);
  // The cells it builds on must join into one document (D92).
  const joined = contributed(me).error;
  if (joined) throw joined;
  const info: RunInfo = extra.run ?? {
    id: `run-${++nextRun}`,
    by: by === "auto" ? "auto" : l.reader(by) ? "reader" : "host",
    trigger: kind,
    ...(extra.action ? { action: { id: extra.action.id, item: extra.action.item } } : {}),
  };
  if (extra.action && !info.action) info.action = { id: extra.action.id, item: extra.action.item };
  const options = extra.options ?? {};
  me.outputs.controllers.get(id)?.abort(new DOMException("superseded", "AbortError"));
  const controller = new AbortController();
  me.outputs.controllers.set(id, controller);
  const external = [options.signal, extra.ceiling?.signal].filter(
    (s): s is AbortSignal => s !== undefined,
  );
  const forward = (s: AbortSignal) => () => controller.abort(s.reason);
  for (const s of external) {
    if (s.aborted) controller.abort(s.reason);
    else s.addEventListener("abort", forward(s), { once: true });
  }
  const fresh = !extra.action;
  const doc = composedDocument(me);
  const state: OutState = me.outputs.outs.get(id) ?? { items: [], status: "idle", seeded: false };
  me.outputs.outs.set(id, state);
  state.run = info;
  state.status = "running";
  delete state.error;
  delete state.step;
  state.startedAt = Date.now();
  state.code = me.model.code;
  state.firstLine = doc.firstLine;
  state.documentHash = doc.hash;
  if (fresh && kind !== "change") {
    show(me, id, [], true);
    state.seeded = false;
  }
  me.outputs.running.add(id);
  touched(me);
  emit(me, id, false);

  const finish = (status: OutputStatus, error?: unknown): OutputSnapshot => {
    if (me.outputs.controllers.get(id) === controller) me.outputs.controllers.delete(id);
    me.outputs.running.delete(id);
    state.status = status;
    delete state.step;
    if (error !== undefined) state.error = errorOf(error);
    touched(me);
    emit(me, id, true);
    return snapshotOf(me, id);
  };
  const limit = options.timeout ?? undefined;
  try {
    const conn = await engineReady(
      me,
      limit ?? START_STEP_MS,
      controller.signal,
      extra.action ? "action" : "run",
      by,
    );
    if (controller.signal.aborted)
      throw controller.signal.reason ?? new DOMException("", "AbortError");
    // A dependency changed a moment ago: the editor holds its text, and the server reads the
    // document from the editor, so the editor takes the new text in place before this run starts (D92).
    for (const client of me.hosts.clients) client.beforeRun?.();
    await me.attach.editorMaking?.catch(() => {});
    await installed(me);
    await connect(me, conn);
    await syncHeadless(me);
    if (controller.signal.aborted)
      throw controller.signal.reason ?? new DOMException("", "AbortError");
    const limits: RunLimits = {
      ...(limit === undefined ? {} : { timeoutMs: limit }),
      onStep: (step) => {
        state.step = step;
        touched(me);
      },
    };
    const stream = (streamed: Item[]) => {
      if (me.outputs.controllers.get(id) !== controller) return;
      show(me, id, streamed, false);
      touched(me);
      emit(me, id, false);
    };
    const selection = me.attach.editor?.selection();
    const firstLine = doc.firstLine;
    const range = decl.needs ? needsRange(me, options.range, selection, decl) : undefined;
    // The kernel admits the produce (D105) and makes a worker's timeout the error `timeout`.
    const why = makeWhy(me, by);
    const result = extra.action
      ? await conn.action(
          {
            output: id,
            textDocument: { uri: conn.uri },
            item: extra.action.item,
            action: extra.action.id,
            ...(extra.action.args === undefined ? {} : { args: extra.action.args }),
          },
          why,
          stream,
          controller.signal,
          limits,
        )
      : await conn.produce(
          {
            output: id,
            textDocument: { uri: conn.uri },
            trigger: kind,
            ...(range ? { range } : {}),
            ...(me.document.tests
              ? { context: [{ name: "tests", text: me.document.tests, role: "tests" as const }] }
              : {}),
            ...(options.args === undefined ? {} : { args: options.args }),
            ...(firstLine > 0 ? { firstLine } : {}),
            ...inputsOf(decl, runInputs(me, id, options)),
          },
          why,
          stream,
          controller.signal,
          limits,
        );
    if (controller.signal.aborted)
      throw controller.signal.reason ?? new DOMException("", "AbortError");
    show(me, id, result.items ?? [], kind === "change" && !extra.action);
    return finish(result.status);
  } catch (error) {
    if (me.outputs.controllers.get(id) !== controller) {
      // A later run took its place: it owns the output now.
      return { ...snapshotOf(me, id), status: "cancelled" };
    }
    if (controller.signal.aborted && controller.signal.reason instanceof PlaygroundError)
      return finish("timeout", controller.signal.reason);
    if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError"))
      return finish("cancelled");
    if (error instanceof PlaygroundError && error.code === "timeout")
      return finish("timeout", error);
    return finish("failed", error);
  } finally {
    for (const s of external) s.removeEventListener("abort", forward(s));
  }
}

/** What the run of `id` asks for up front: the call's own, over what the features supply (D91). */
function runInputs(me: Parts, id: string, given: RunOptions): RunOptions {
  let inputs = given;
  for (const client of me.hosts.clients) inputs = client.inputs?.(id, inputs) ?? inputs;
  return inputs;
}

/** The range an output that `needs` one gets: the host's, else the editor's selection. */
function needsRange(
  me: Parts,
  given: RangeInput | undefined,
  selection: { from: number; to: number } | undefined,
  decl: OutputDecl,
): Range | undefined {
  const layout = documentLayout(me);
  const code =
    given !== undefined
      ? resolveRange(given, layout)
      : selection
        ? codeRangeOf(layout.code, selection.from, selection.to)
        : undefined;
  if (!code) return undefined;
  const doc = toDocumentRange(code, layout);
  // `position` is the cursor: an empty range at the selection's head.
  return decl.needs === "position" ? { start: doc.end, end: doc.end } : doc;
}

function act(
  me: Parts,
  output: string,
  item: string,
  action: string,
  args?: unknown,
  options: { by?: By } = {},
): Promise<RunResult> {
  const by = options.by ?? "host";
  const o = me.outputs.outs.get(output);
  if (!o || o.seeded || !o.run || staleness(me, o))
    return Promise.reject(
      new PlaygroundError(
        "cancelled",
        `the output "${output}" is not live: its buttons belong to another run or to older code`,
        { output },
      ),
    );
  const run: RunInfo = {
    id: `run-${++nextRun}`,
    by: me.session.conn?.reader(by) ? "reader" : "host",
    trigger: "demand",
    action: { id: action, item },
  };
  return produce(me, output, by, "demand", {
    run,
    action: { id: action, item, ...(args === undefined ? {} : { args }) },
  }).then((snapshot) => ({ run, outputs: { [output]: snapshot } }));
}

/** Read-only, or with no editor to type in (the `none` rung implies it, D114). */
function readOnly(me: Parts): boolean {
  return (me.options.readOnly ?? false) || me.options.editor === "none";
}

function edit(me: Parts, options: { editor?: EditorRung } = {}): void {
  const fallback = settings().defaults.editor;
  const raised =
    options.editor ?? (fallback === undefined || fallback === "none" ? "full" : fallback);
  me.model.update(
    editorRung(me) === "none" ? { readOnly: false, editor: raised } : { readOnly: false },
  );
}

function tokens(me: Parts): Token[] {
  const l = me.session.conn?.package;
  if (!l) return [];
  if (!me.attach.highlighter || me.attach.highlightingFor !== l.grammarSource) {
    void loadHighlight(me, l).then(
      () => touched(me),
      () => {},
    );
    return [];
  }
  return me.attach.highlighter
    .tokenize(l.grammar, me.model.code)
    .filter((t) => t.classes !== "" && t.to > t.from);
}

function attach(
  me: Parts,
  host: HTMLElement,
  options: { defer?: boolean; editor?: EditorFactory } = {},
): Promise<void> {
  if (options.editor) me.attach.adapter = options.editor;
  if (me.attach.host !== host) {
    if (me.attach.editor) me.model.detach();
    me.attach.host = host;
  }
  if (options.defer || editorRung(me) === "none") return Promise.resolve();
  const mode = me.model.load;
  if (mode === "eager" || me.attach.editor) return needEditor(me).then(() => undefined);
  whenWanted(me, host, mode);
  refresh(me);
  return Promise.resolve();
}

/** Makes the editor when `mode` says so; at once where the browser cannot tell. */
function whenWanted(me: Parts, host: HTMLElement, mode: Exclude<LoadMode, "eager">): void {
  me.attach.stopWaiting?.call(me.model);
  const make = () => {
    me.attach.stopWaiting?.call(me.model);
    if (me.attach.host === host) void needEditor(me).catch(() => {});
  };
  const g = globalThis as {
    IntersectionObserver?: typeof IntersectionObserver;
    requestIdleCallback?: (f: () => void) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (mode === "visible" && g.IntersectionObserver) {
    const seen = new g.IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) make();
    });
    seen.observe(host);
    me.attach.stopWaiting = () => seen.disconnect();
  } else if (mode === "idle") {
    if (g.requestIdleCallback) {
      const id = g.requestIdleCallback(make);
      me.attach.stopWaiting = () => g.cancelIdleCallback?.(id);
    } else {
      const id = setTimeout(make, 1);
      me.attach.stopWaiting = () => clearTimeout(id);
    }
  } else if (mode === "click") {
    const events = ["pointerdown", "focusin"] as const;
    for (const type of events) host.addEventListener(type, make, { once: true });
    me.attach.stopWaiting = () => {
      for (const type of events) host.removeEventListener(type, make);
    };
  } else make();
}

/** The editor's rung changed (D114): make, raise, lower or drop the editor, keeping the text. */
function rungChanged(me: Parts): void {
  const rung = editorRung(me);
  if (rung === "none") {
    me.attach.stopWaiting?.call(me.model);
    me.attach.stopWaiting = undefined;
    dropEditor(me);
  } else if (
    me.attach.editor &&
    !me.attach.adapter &&
    me.attach.editorPlain !== (rung === "plain")
  ) {
    // Between the browser's field and CodeMirror: the text goes over, the editor is made again.
    dropEditor(me);
    if (me.attach.host) void needEditor(me).catch(() => {});
  } else if (!me.attach.editor && me.attach.host) void needEditor(me).catch(() => {});
  for (const client of me.hosts.clients) client.rung?.(rung, me.session.conn);
  const conn = me.session.conn;
  if (rung === "full" && conn?.state.kind === "ready") void connect(me, conn).catch(() => {});
  refresh(me);
}

/** The editor goes, its text stays: the page's own code shows again (`editor="none"`). */
function dropEditor(me: Parts): void {
  const editor = me.attach.editor;
  if (!editor) return;
  editorIs(me, undefined);
  me.document.code = editor.text();
  me.attach.editor = undefined;
  me.attach.editorMaking = undefined;
  editor.destroy();
}

function detach(me: Parts): void {
  me.attach.stopWaiting?.call(me.model);
  me.attach.stopWaiting = undefined;
  const editor = me.attach.editor;
  if (editor) {
    editorIs(me, undefined);
    me.document.code = editor.text();
  }
  me.attach.editor = undefined;
  me.attach.editorMaking = undefined;
  editor?.destroy();
  me.attach.host = undefined;
  if (me.session.headless || [...me.hosts.clients].some((client) => client.open?.()))
    void syncHeadless(me).catch(() => {});
  editorIs(me, undefined);
  refresh(me);
}

async function needEditor(me: Parts): Promise<EditorAdapter> {
  if (me.attach.editor) return me.attach.editor;
  const host = me.attach.host;
  if (editorRung(me) === "none")
    throw new PlaygroundError("cancelled", 'no editor: this playground has editor="none"');
  if (!host) throw new PlaygroundError("cancelled", "no editor: nothing was attached to show one");
  me.attach.editorMaking ??= makeEditor(me, host);
  await me.attach.editorMaking;
  if (!me.attach.editor) throw new PlaygroundError("cancelled", "the editor was detached");
  return me.attach.editor;
}

/** The package's highlighter: the chunk, then the grammar, which nothing fetched before this. */
function loadHighlight(me: Parts, l: Connection["package"]): Promise<Highlighter> {
  if (!me.attach.highlighting || me.attach.highlightingFor !== l.grammarSource) {
    me.attach.highlightingFor = l.grammarSource;
    me.attach.highlighter = undefined;
    const making = import("../highlight.ts")
      .then((m) => m.highlighterOf(l))
      .then((highlighter) => {
        if (me.attach.highlightingFor === l.grammarSource) me.attach.highlighter = highlighter;
        return highlighter;
      });
    me.attach.highlighting = making;
    // A failure is tried again at the next call, not remembered.
    making.catch(() => {
      if (me.attach.highlighting === making) me.attach.highlighting = undefined;
    });
  }
  return me.attach.highlighting;
}

async function makeEditor(me: Parts, host: HTMLElement): Promise<void> {
  const gone = () => me.disposed || me.attach.host !== host || editorRung(me) === "none";
  // The `plain` rung's field has no colours: its chunk alone, no highlighter (D120). A site's own
  // editor gets the highlighter at every rung.
  const plain = editorRung(me) === "plain" && !me.attach.adapter;
  // The highlighter's chunk comes with the editor's; the grammar is fetched once the package is known.
  const [createEditor] = await Promise.all([
    me.attach.adapter ??
      (plain
        ? import("../editor/plain.ts").then((m) => m.createPlainEditor as unknown as EditorFactory)
        : import("../editor.ts").then((m) => m.createEditor)),
    plain ? undefined : import("../highlight.ts"),
    me.session.ready,
    me.document.loaded,
    installed(me),
  ]).catch((e) => {
    me.attach.editorMaking = undefined;
    throw asError(e);
  });
  if (gone()) {
    me.attach.editorMaking = undefined;
    return;
  }
  // The site's CodeMirror extensions, for the editor that is CodeMirror (D124).
  const extensions =
    plain || me.attach.adapter
      ? []
      : await import("../editor.ts").then((m) =>
          m.siteExtensions(me.options.editorExtensions, siteSettings.editorExtensions),
        );
  const highlighter = plain
    ? (undefined as never)
    : await loadHighlight(me, (me.session.conn as Connection).package).catch((e) => {
        me.attach.editorMaking = undefined;
        throw asError(e);
      });
  if (gone()) {
    me.attach.editorMaking = undefined;
    return;
  }
  const conn = me.session.conn as Connection;
  const l = conn.package;
  const options = me.options;
  const code = me.document.code;
  const prefix = editorPrefix(me);
  const editor = createEditor({
    host,
    doc: code,
    ...(prefix ? { prefix } : {}),
    // A cell that builds on others gets a toggle line later: keep its place (D106).
    reserve: me.document.declared.length > 0,
    highlighter,
    language: l.grammar,
    readOnly: readOnly(me),
    ...(options.keymap ? { keymap: options.keymap } : {}),
    label: options.label ?? `${l.manifest.name} code`,
    ...(l.manifest.editor?.indentUnit ? { indent: l.manifest.editor.indentUnit } : {}),
    ...(l.manifest.editor?.wordChars ? { wordChars: l.manifest.editor.wordChars } : {}),
    ...(options.disable ? { disable: options.disable } : {}),
    ...(extensions.length > 0 ? { extensions } : {}),
    unavailable: () =>
      me.state.current.server === "none"
        ? "This language has no language server."
        : me.state.current.server === "starting"
          ? "The language server is starting."
          : "Nothing yet: the language server is not started.",
    onRun: (event) => void me.model.run(undefined, { by: event ?? "host" }).catch(() => {}),
    onHover: (position) => {
      for (const client of me.hosts.clients) client.hover?.(position);
    },
    ...(options.start === "focus"
      ? {
          onFocus: () => {
            if (me.session.conn?.state.kind === "idle") void me.model.activate().catch(() => {});
          },
        }
      : {}),
    onLocalChange: (changes, text, typed) => {
      me.document.lastTyped = typed;
      localChange(me, changes, text, me.document.nextBy ?? "reader");
    },
    onChange: (text, remote) => codeChanged(me, text, remote),
  });
  if (me.disposed || me.attach.host !== host) {
    editor.destroy();
    return;
  }
  me.attach.editor = editor;
  me.attach.editorPlain = plain;
  if (options.keymap) void editor.setKeymap(options.keymap);
  if (me.attach.focusQueued) {
    editor.focus(me.attach.focusQueued.at);
    me.attach.focusQueued = undefined;
  }
  editorIs(me, editor);
  if (conn.state.kind === "ready") void connect(me, conn).catch(() => {});
  refresh(me);
}

/** The features that follow the editor hear that one was made, or that there is none. */
function editorIs(me: Parts, editor: EditorAdapter | undefined): void {
  for (const client of me.hosts.clients) client.editor?.(editor, me.session.conn);
}

function focus(me: Parts, options: FocusOptions & { at?: "start" | "end" } = {}): void {
  if (me.attach.editor) {
    me.attach.editor.focus(options.at);
    return;
  }
  me.attach.focusQueued = options;
  if (me.attach.host) void needEditor(me).catch(() => {});
}

function use<Api>(me: Parts, feature: Feature<Api>): Api {
  if (me.hosts.features.has(feature.name)) return me.hosts.features.get(feature.name) as Api;
  if (me.disposed) throw new Error(`use(${feature.name}): the playground was disposed`);
  const own = (feature as Partial<BuiltinFeature>)[BUILTIN] === true;
  if (!own && !feature.name.includes("."))
    throw new TypeError(
      `A feature of a third party has a dot in its name, like "acme.grader": "${feature.name}"`,
    );
  for (const need of feature.needs ?? []) me.model.use(need);
  const api = feature.install(hostFor(me, feature, own));
  me.hosts.features.set(feature.name, api);
  return api;
}

function loadFeature<N extends keyof FeatureApis>(me: Parts, name: N): Promise<FeatureApis[N]> {
  if (me.hosts.features.has(name))
    return Promise.resolve(me.hosts.features.get(name) as FeatureApis[N]);
  let loading = me.hosts.loading.get(name);
  if (!loading) {
    const load = me.hosts.loaders?.[name];
    if (!load)
      return Promise.reject(
        new TypeError(
          `no loader for the feature "${name}": a model made by createModel() takes the feature you import, use(feature)`,
        ),
      );
    loading = load(me.model, me.options).then((feature) => me.model.use(feature));
    me.hosts.loading.set(name, loading);
    const done = () => me.hosts.loading.delete(name);
    loading.then(done, done);
  }
  return loading as Promise<FeatureApis[N]>;
}

/** The features this model started loading are in: a run and an editor wait for them. */
async function installed(me: Parts): Promise<void> {
  while (me.hosts.loading.size > 0)
    await Promise.all([...me.hosts.loading.values()]).catch(() => undefined);
}

function hostFor(me: Parts, feature: Feature, own: boolean): FeatureHost | BuiltinHost {
  const off =
    <T>(set: Set<T>, value: T) =>
    () =>
      void set.delete(value);
  const host: FeatureHost = {
    model: me.model,
    slice: <T extends object>(initial: T, derive?: () => Partial<T>): Slice<T> => {
      if (own) {
        Object.assign(me.state.slices, initial);
        if (derive) me.state.derived.add(derive);
        const keys = Object.keys(initial) as (keyof T)[];
        publish(me);
        return {
          get: () => Object.fromEntries(keys.map((k) => [k, me.state.slices[k as string]])) as T,
          set: (next) => {
            Object.assign(me.state.slices, next);
            publish(me);
          },
        };
      }
      me.state.ext[feature.name] = { ...initial };
      if (derive) me.state.extDerive.set(feature.name, derive);
      publish(me);
      return {
        get: () => me.state.ext[feature.name] as T,
        set: (next) => {
          me.state.ext[feature.name] = { ...me.state.ext[feature.name], ...next };
          publish(me);
        },
      };
    },
    document: (contribute) => {
      me.document.contributions.add(contribute);
      return off(me.document.contributions, contribute);
    },
    onCode: (listener) => {
      me.document.codeListeners.add(listener);
      return off(me.document.codeListeners, listener);
    },
    link: (methods, notifications = []) => link(me, methods, notifications),
    onDispose: (run) => void me.hosts.disposers.push(run),
  };
  return own ? { ...host, core: internals(me) } : host;
}

/** What a built-in feature reaches beyond `FeatureHost` (`internals.ts`). */
function internals(me: Parts): Internals {
  return {
    options: me.options,
    ready: me.session.ready,
    connection: () => me.session.conn,
    package: () => (me.session.conn as Connection).package,
    why: (by) => makeWhy(me, by),
    document: () => composedDocument(me),
    trust: () => trust(me),
    autorun: async () => {
      await me.session.ready;
      return me.session.conn?.autorun();
    },
    provenances: () => [
      ...contributed(me).before.map((part) => part.provenance ?? "foreign"),
      me.document.provenance,
    ],
    prefix: () => editorPrefix(me),
    placeEngine: () => placeEngine(me),
    scheduleLive: () => scheduleLive(me),
    syncDocument: () => syncHeadless(me),
    layout: () => documentLayout(me),
    editor: () => me.attach.editor,
    uri: () => uri(me),
    rung: () => editorRung(me),
    hasServer: (conn) => hasLanguageServer(me, conn),
    wantsServer: () => wantsServer(me),
    serverState: (next) => {
      me.session.serverState = next;
    },
    get state() {
      return me.state.current;
    },
    refresh: () => refresh(me),
    touched: () => touched(me),
    fail: (error) => {
      me.session.engineError ??= asError(error);
    },
    sync: (conn, message) => sync(me, conn, message),
    closeHeadless: () => closeHeadless(me),
    source: (source) => {
      me.document.sources.add(source);
      return () => void me.document.sources.delete(source);
    },
    loadStored: (force) => loadStored(me, force),
    get edited() {
      return me.document.edited;
    },
    set edited(value: boolean) {
      me.document.edited = value;
    },
    fallback: (text) => {
      if (readOnly(me)) return ignored(me);
      provenanceIs(me, "page");
      if (me.attach.editor) me.attach.editor.applyRemote(diffText(me.attach.editor.text(), text));
      else me.document.code = text;
      touched(me);
    },
    engine: (client) => {
      me.hosts.clients.add(client);
      // A feature loaded after the editor was made (`lsp` loads when the engine connects) follows it from now.
      if (me.attach.editor) client.editor?.(me.attach.editor, me.session.conn);
      return () => void me.hosts.clients.delete(client);
    },
  };
}

/** The language server's queries from the methods a feature named, over the connection's closed list (D111). */
function link(
  me: Parts,
  methods: readonly QueryMethod[],
  notifications: readonly QueryNotification[],
): Link {
  for (const m of methods)
    if (!(QUERIES as readonly string[]).includes(m))
      throw new TypeError(`${m} is not a query: a feature's link sends only ${QUERIES.join(", ")}`);
  for (const n of notifications)
    if (!(QUERY_NOTIFICATIONS as readonly string[]).includes(n))
      throw new TypeError(
        `${n} is not a query notification: a feature's link sends only ${QUERY_NOTIFICATIONS.join(", ")}`,
      );
  return {
    request: async <T>(method: QueryMethod, params?: unknown, options?: { timeoutMs?: number }) => {
      if (!methods.includes(method))
        throw new TypeError(`this feature's link did not name ${method}`);
      await me.session.ready;
      return (await placed(me)).request<T>(method, params, options).result;
    },
    notify: (method, params) => {
      if (!notifications.includes(method))
        throw new TypeError(`this feature's link did not name ${method}`);
      me.session.conn?.notify(method, params);
    },
  };
}

/** Tells the features' code listeners. */
function codeIs(me: Parts, code: string, by: CodeChange["by"], from: CodeChange["from"]): void {
  for (const listener of [...me.document.codeListeners]) listener({ code, by, from });
}

export class Model extends EventTarget {
  readonly #m: Parts;

  constructor(options: PlaygroundOptions, facade?: { loaders: FeatureLoaders; empty: object }) {
    super();
    const _set = settings();
    const me: Parts = {
      model: this,
      options,
      catalog: catalog(options.base),
      id: ++nextId,
      disposed: false,
      session: new SessionState(),
      document: new DocumentState(options),
      outputs: new OutputsState(options),
      attach: new AttachState(),
      state: new SnapshotState(),
      hosts: new HostsState(facade?.loaders),
    };
    this.#m = me;
    Object.assign(me.state.slices, facade?.empty);
    me.state.store = createStore<CoreSnapshot>(buildSnapshot(me));
    trackSince(this, () => me.document.since);
    const loadingPackage = connectEngine(me).then(
      () => {},
      (error: unknown) => {
        me.session.packageError = asError(error);
        refresh(me);
        throw me.session.packageError;
      },
    );
    // A rejection nobody reads is not an unhandled one: `ready` is what reports it.
    loadingPackage.catch(() => {});
    me.session.ready = loadingPackage;
    me.document.loaded = loadStored(me).then(() => {});
    if (options.id)
      me.document.offCell = (options.cells ?? cellsOf()).register(options.id, this[CELL]);
  }

  /**
   * Changes what a page may change on a live playground: where edits are kept
   * (a new `storageKey` loads that key's program at once), `share`, `start`,
   * `label`, `runTimeout`, `readOnly`, `editor`, `disable`, `keymap`, `live`. `readOnly`
   * and `editor` change the editor in place (D114: the selection, scroll and history stay;
   * a higher rung loads its chunk now, a lower one keeps the text); the editor is made
   * again for `label` and `disable`.
   */
  update(
    changes: Partial<
      Pick<
        PlaygroundOptions,
        | "start"
        | "label"
        | "share"
        | "storage"
        | "storageKey"
        | "runTimeout"
        | "readOnly"
        | "editor"
        | "disable"
        | "keymap"
        | "live"
        | "markers"
        | "bands"
        | "removed"
      >
    >,
  ): void {
    const options = this.#m.options as unknown as Record<string, unknown>;
    const editorOnes = ["label", "disable"];
    let rebuild = false;
    for (const [key, value] of Object.entries(changes)) {
      if (value === undefined) delete options[key];
      else options[key] = value;
      if (editorOnes.includes(key)) rebuild = true;
    }
    if ("live" in changes) this.live = changes.live ?? "shown";
    if ("keymap" in changes) void this.#m.attach.editor?.setKeymap(changes.keymap ?? "default");
    if ("readOnly" in changes || "editor" in changes)
      this.#m.attach.editor?.setReadOnly(readOnly(this.#m));
    if ("editor" in changes) rungChanged(this.#m);
    const host = this.#m.attach.host;
    if (rebuild && this.#m.attach.editor && host) {
      this.#m.document.code = this.#m.attach.editor.text();
      this.detach();
      void this.attach(host);
    }
    refresh(this.#m);
  }

  get ready(): Promise<void> {
    return this.#m.session.ready;
  }

  get catalog(): CatalogView {
    return this.#m.catalog;
  }

  get language(): LanguageInfo | undefined {
    return language(this.#m);
  }

  get outputs(): readonly OutputDecl[] {
    return this.#m.session.conn?.manifest.outputs ?? [];
  }

  get workerFeatures(): readonly string[] {
    return this.#m.session.conn?.negotiated.worker ?? [];
  }

  get state(): PlaygroundState {
    return this.#m.state.current;
  }

  // ---- the snapshot

  readonly subscribe = (listener: () => void): (() => void) =>
    this.#m.state.store.subscribe(listener);

  getSnapshot(): CoreSnapshot {
    return this.#m.state.store.get();
  }

  get snapshot(): CoreSnapshot {
    return this.#m.state.store.get();
  }

  select<T>(pick: (snapshot: CoreSnapshot) => T): Selection<T> {
    return this.#m.state.store.select(pick);
  }

  get phase(): Phase {
    return this.#m.state.store.get().phase;
  }

  get load(): LoadMode {
    return this.#m.options.load ?? "eager";
  }

  // ---- the document

  get code(): string {
    return this.#m.attach.editor?.text() ?? this.#m.document.code;
  }

  get provenance(): Provenance {
    return this.#m.document.provenance;
  }

  get foreign(): boolean {
    return trust(this.#m) === "foreign" || this.#m.session.conn?.package.provenance === "foreign";
  }

  set code(value: string) {
    this.loadText(value);
  }

  loadText(text: string, options: { provenance?: "page" | "foreign" } = {}): void {
    loadText(this.#m, text, options);
  }

  get setup(): string | undefined {
    return this.#m.document.setup;
  }

  set setup(value: string | undefined) {
    hidden(this.#m, { setup: value || undefined });
  }

  get prelude(): string | undefined {
    return this.#m.document.prelude;
  }

  set prelude(value: string | undefined) {
    hidden(this.#m, { prelude: value || undefined });
  }

  get tests(): string | undefined {
    return this.#m.document.tests;
  }

  set tests(value: string | undefined) {
    this.#m.document.tests = value || undefined;
    refresh(this.#m);
  }

  // ---- cells that build on earlier cells (D92, D117)

  /** The model itself, whatever wraps it: the identity of a cell. */
  get [CELL](): Cell {
    return this as unknown as Cell;
  }

  get id(): string | undefined {
    return this.#m.options.id;
  }

  /** The accessible name of the editor, as the cells that build on this one call it. */
  get label(): string | undefined {
    return this.#m.options.label;
  }

  /** The package's id once it is loaded: dependencies in another language are refused by it. */
  get languageId(): string | undefined {
    return this.#m.session.conn?.manifest.id;
  }

  get dependsOn(): readonly (Playground | string)[] {
    return this.#m.document.declared;
  }

  set dependsOn(value: readonly (Playground | string)[]) {
    this.#m.document.declared = [...value];
    for (const client of this.#m.hosts.clients) client.declared?.();
  }

  applyChanges(changes: readonly TextChange[], options: { as?: "host" | "reader" } = {}): void {
    applyChanges(this.#m, changes, options);
  }

  insertText(text: string, options: { at?: "cursor" | "end" } = {}): Promise<boolean> {
    return insertText(this.#m, text, options);
  }

  get selection(): CodeRange {
    const s = this.#m.attach.editor?.selection() ?? { from: 0, to: 0 };
    return codeRangeOf(this.code, s.from, s.to);
  }

  // ---- outputs

  /** Which outputs stay current (`live`). Changing it produces what became live. */
  get live(): Live {
    return this.#m.outputs.live;
  }

  set live(value: Live) {
    this.#m.outputs.live = value;
    queueMicrotask(() => produceDue(this.#m));
  }

  follow(output: string): () => void {
    return follow(this.#m, output);
  }

  output(id: string): OutputSnapshot {
    return snapshotOf(this.#m, id);
  }

  /** The step a running output reports, and when it began (for a status line). */
  progressOf(id: string): { step?: string; since?: number } {
    const o = this.#m.outputs.outs.get(id);
    return {
      ...(o?.step === undefined ? {} : { step: o.step }),
      ...(o?.startedAt === undefined ? {} : { since: o.startedAt }),
    };
  }

  isStale(snapshot: OutputSnapshot | ItemsDetail): boolean {
    return isStale(this.#m, snapshot);
  }

  isLive(snapshot: string | OutputSnapshot | ItemsDetail): boolean {
    return isLive(this.#m, snapshot);
  }

  seed(given: OutputSnapshot | readonly OutputSnapshot[]): void {
    seed(this.#m, given);
  }

  activate(options: { by?: By } = {}): Promise<void> {
    return activate(this.#m, options);
  }

  run(outputs?: string | readonly string[], options: RunOptions = {}): Run {
    return run(this.#m, outputs, options);
  }

  act(
    output: string,
    item: string,
    action: string,
    args?: unknown,
    options: { by?: By } = {},
  ): Promise<RunResult> {
    return act(this.#m, output, item, action, args, options);
  }

  cancel(output?: string): void {
    for (const [id, controller] of [...this.#m.outputs.controllers])
      if (output === undefined || id === output)
        controller.abort(new DOMException("cancelled", "AbortError"));
  }

  stop(): void {
    this.cancel();
    // The engine stops unless another playground holds it.
    this.#m.session.conn?.stop();
  }

  async reset(): Promise<void> {
    const l = this.#m.session.conn;
    this.cancel();
    if (l && l.state.kind === "ready") await l.reset().catch(() => {});
    this.#m.outputs.outs.clear();
    this.#m.outputs.autoTried.clear();
    if (this.#m.attach.editor) this.#m.attach.editor.setText(this.#m.document.original);
    else {
      this.#m.document.code = this.#m.document.original;
      documentChanged(this.#m, "host");
    }
    // After the editor's own change event, which counts as the reader's.
    provenanceIs(this.#m, "page");
    await Promise.all([...this.#m.hosts.clients].map((client) => client.reset?.()));
    touched(this.#m);
  }

  // ---- queries

  get firstLine(): number {
    return firstLineOf(documentLayout(this.#m));
  }

  toCodeRange(range: Range, options: { firstLine?: number } = {}): CodeRange {
    return toCode(range, documentLayout(this.#m), options.firstLine);
  }

  /** The editor refuses edits: `readOnly`, or the `none` rung. */
  get readOnly(): boolean {
    return readOnly(this.#m);
  }

  /**
   * Makes the code editable (D118): clears `readOnly` and, from the `none` rung, raises it to
   * `options.editor`, else `configure({ defaults: { editor } })`, else `full`, loading the editor
   * only then. The Edit control's press; a site may call it too.
   */
  edit(options: { editor?: EditorRung } = {}): void {
    edit(this.#m, options);
  }

  /**
   * The grammar's tokens of the code: empty until the highlighter's chunk has loaded (the first
   * call starts it, and the listeners hear when it is there; D112).
   */
  tokens(): Token[] {
    return tokens(this.#m);
  }

  // ---- the editor

  attach(
    host: HTMLElement,
    options: { defer?: boolean; editor?: EditorFactory } = {},
  ): Promise<void> {
    return attach(this.#m, host, options);
  }

  detach(): void {
    detach(this.#m);
  }

  /** Switches the key bindings of the editor (the `keymap` attribute). */
  setKeymap(keymap: Keymap): void {
    this.#m.options.keymap = keymap;
    void this.#m.attach.editor?.setKeymap(keymap);
  }

  focus(options: FocusOptions & { at?: "start" | "end" } = {}): void {
    focus(this.#m, options);
  }

  /** The editor, once made (for a host that wants CodeMirror's own view). */
  get editor(): EditorAdapter | undefined {
    return this.#m.attach.editor;
  }

  // ---- features (D117)

  /**
   * Installs `feature` once (its `needs` first) and gives its API; the same API after. A
   * built-in feature gets the model's internals too; a third party's gets `FeatureHost` and
   * nothing more, and its name has a dot (`acme.grader`).
   */
  use<Api>(feature: Feature<Api>): Api {
    return use(this.#m, feature);
  }

  /**
   * Installs the built-in feature `name` (a row of `modules.ts`), importing its chunk now. A
   * model that came from `createModel()` has no loader: it takes `use(feature)` instead.
   */
  loadFeature<N extends keyof FeatureApis>(name: N): Promise<FeatureApis[N]> {
    return loadFeature(this.#m, name);
  }

  /** The API of the built-in feature `name` if it is installed, else nothing (it does not load it). */
  installed<N extends keyof FeatureApis>(name: N): FeatureApis[N] | undefined {
    return this.#m.hosts.features.get(name) as FeatureApis[N] | undefined;
  }

  /** Whether the feature `name` is installed. */
  hasFeature(name: string): boolean {
    return this.#m.hosts.features.has(name);
  }

  /** Settles once the features this model started loading are in (a failed one is not waited for twice). */
  whenInstalled(): Promise<void> {
    return installed(this.#m);
  }

  dispose(): void {
    if (this.#m.disposed) return;
    // A pending save is not lost: the features write what they hold before the model goes.
    for (const client of this.#m.hosts.clients) client.disposing?.();
    this.#m.disposed = true;
    clearTimeout(this.#m.outputs.changeTimer);
    this.#m.document.offCell?.call(this);
    this.#m.document.offCell = undefined;
    this.cancel();
    this.#m.attach.stopWaiting?.call(this);
    this.#m.session.offEngine?.call(this);
    if (this.#m.attach.editor) editorIs(this.#m, undefined);
    this.#m.attach.editor?.destroy();
    this.#m.attach.editor = undefined;
    for (const run of this.#m.hosts.disposers.splice(0).reverse()) run();
    // After the editor and the session closed their document through it.
    this.#m.session.conn?.close();
    publish(this.#m);
    this.#m.state.store.dispose();
  }
}

if (typeof Symbol.dispose === "symbol")
  Object.defineProperty(Model.prototype, Symbol.dispose, {
    value(this: Model) {
      this.dispose();
    },
    configurable: true,
    writable: true,
  });

/** Makes the model core: no feature is installed (`use()` installs one, D117). */
export function createModel(options: PlaygroundOptions): Model {
  return new Model(options);
}
