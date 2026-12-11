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
 * The class is the public object and the wiring (D137). What it does is in the modules beside it:
 * `state.ts` (the snapshot), `document.ts` (code, provenance, composition), `session.ts` (the
 * engine's connection, the language server's document), `outputs.ts` (runs, staleness),
 * `editor-attach.ts` (the editor and its rungs), as functions over one record of the model's state
 * (`parts.ts`), each taking it first, as `me`.
 */

import type { CodeRange, ItemsDetail, OutputSnapshot, RunResult } from "../../data/snapshot.ts";
import {
  type By,
  type CatalogView,
  type Connection,
  catalog,
  QUERIES,
  QUERY_NOTIFICATIONS,
  type QueryMethod,
  type QueryNotification,
  settings,
} from "../../kernel/index.ts";
import type { OutputDecl, Range } from "../../protocol/index.ts";
import { CELL, type Cell, cellsOf } from "../cells.ts";
import { diffText, type TextChange } from "../changes.ts";
import { codeRangeOf, firstLineOf, toCodeRange as toCode } from "../code-range.ts";
import type { EditorAdapter, EditorFactory, Keymap } from "../editor.ts";
import type { Playground } from "../facade.ts";
import type {} from "../features/input.ts";
import type { Token } from "../highlight.ts";
import type { Provenance } from "../storage.ts";
import { createStore, type Selection } from "../store.ts";
import {
  applyChanges,
  composedDocument,
  contributed,
  DocumentState,
  documentChanged,
  documentLayout,
  editorPrefix,
  hidden,
  ignored,
  insertText,
  loadStored,
  loadText,
  makeWhy,
  provenanceIs,
  trust,
} from "./document.ts";
import {
  AttachState,
  attach,
  detach,
  edit,
  editorIs,
  editorRung,
  focus,
  readOnly,
  rungChanged,
  tokens,
} from "./editor-attach.ts";
import type { Feature, FeatureApis, FeatureHost, Link, Slice } from "./feature.ts";
import {
  BUILTIN,
  type BuiltinFeature,
  type BuiltinHost,
  type EngineClient,
  type Internals,
} from "./internals.ts";
import {
  act,
  follow,
  isLive,
  isStale,
  OutputsState,
  produceDue,
  run,
  scheduleLive,
  seed,
  snapshotOf,
} from "./outputs.ts";
import type { Parts } from "./parts.ts";
import {
  activate,
  asError,
  closeHeadless,
  connectEngine,
  hasLanguageServer,
  language,
  placed,
  placeEngine,
  SessionState,
  sync,
  syncHeadless,
  uri,
  wantsServer,
} from "./session.ts";
import { trackSince } from "./since.ts";
import {
  buildSnapshot,
  type CoreSnapshot,
  publish,
  refresh,
  SnapshotState,
  touched,
} from "./state.ts";
import type {
  EditorRung,
  LanguageInfo,
  Live,
  LoadMode,
  Phase,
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
export async function installed(me: Parts): Promise<void> {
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
