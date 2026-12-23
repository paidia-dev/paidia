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
 * `editor-attach.ts` (the editor and its rungs), `tokens.ts` (the highlighter and `tokens()`),
 * `speech.ts` (the language of the titles), `hosts.ts` (features), as functions over one record of
 * the model's state (`parts.ts`), each taking it first, as `me`.
 */

import type { PreloadStage } from "../../data/preload.ts";
import { SESSION_NAME } from "../../data/attributes.ts";
import type { CodeRange, ItemsDetail, OutputSnapshot, RunResult } from "../../data/snapshot.ts";
import type { StatesSource } from "../../data/states.ts";
import {
  type By,
  type PackageIndex,
  packageIndex,
  checkVariant,
  onConfigure,
} from "../../kernel/index.ts";
import { own } from "../../protocol/freeze.ts";
import { METHOD, type OutputDecl, type Range } from "../../protocol/index.ts";
import { CELL, type Cell, cellsOf } from "../cells.ts";
import type { TextChange } from "../changes.ts";
import { codeRangeOf, firstLineOf, toCodeRange as toCode } from "../code-range.ts";
import { lineFeeds } from "../dedent.ts";
import type { EditorAdapter, EditorFactory, Keymap } from "../editor.ts";
import type { Model } from "../facade.ts";
import { foreignTexts } from "../foreign-texts.ts";
import type {} from "../features/input.ts";
import type { Token } from "../highlight.ts";
import { onPreference, preferences } from "../preferences.ts";
import type { Provenance } from "../storage.ts";
import type { Selection } from "../store.ts";
import {
  applyChanges,
  type BeforeReset,
  DocumentState,
  documentLayout,
  hidden,
  insertText,
  loadStored,
  loadText,
  putText,
  resetCode,
  resetStands,
  trust,
  withLineFeeds,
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
} from "./editor-attach.ts";
import { asError } from "./errors.ts";
import type {
  PlaygroundEventDetailListener,
  PlaygroundEventForwarder,
  PlaygroundEventListener,
} from "./events.ts";
import type { LoadableFeature } from "../features/table.ts";
import type { Disposer, Feature, FeatureApis } from "./feature.ts";
import { feature, featureOptions, HostsState, heard, installed, loadWanted, use } from "./hosts.ts";
import {
  act,
  clearOutputs,
  invalidate,
  shown,
  isLive,
  isStale,
  OutputsState,
  produceDue,
  run,
  seed,
  sessionName,
  snapshotOf,
  stopRuns,
} from "./outputs.ts";
import type { Parts } from "./parts.ts";
import { activate, connectEngine, language, preload, SessionState, unnameAll } from "./session.ts";
import { trackSince } from "./since.ts";
import { chooseLanguage, speak } from "./speech.ts";
import { publish, refresh, SnapshotState, startSnapshot, touched } from "./state.ts";
import { TokensState, tokens } from "./tokens.ts";
import type {
  EditorRung,
  LanguageInfo,
  Live,
  RunProgress,
  LoadMode,
  ModelSnapshot,
  Phase,
  PlaygroundOptions,
  PlaygroundState,
  PlaygroundUpdate,
  Run,
  RunOptions,
  StaticLines,
} from "./types.ts";

let nextId = 0;

/** A `session` option (D145): the page's own name. The colon is the model's, for `:foreign`. */
const SESSION = SESSION_NAME;

/** Throws for a `session` option that is not a plain name. */
function checkSession(value: unknown): void {
  if (value !== undefined && (typeof value !== "string" || !SESSION.test(value)))
    throw new TypeError(
      `session: a name of letters, digits, ".", "_" and "-", at most 64 characters, starting with a letter or digit, not ${JSON.stringify(value)}`,
    );
}

/**
 * The playground's options as they are now (`FeatureHost.options()`), for the facade: a function,
 * not a member, so no script of the page reads them from the model.
 */
export let optionsOf: (model: ModelCore) => Readonly<PlaygroundOptions>;

/** What a class built on `ModelCore` installs from the start (`facade.ts`): its features' rows, and its snapshot's empty keys. */
export interface Facade {
  readonly rows: readonly LoadableFeature[];
  readonly empty: object;
}

/**
 * The static method of a class built on `ModelCore` that gives its facade, read at each construction:
 * not a constructor parameter, so the model's public face takes its options alone. The core's
 * root does not export the key.
 */
export const FACADE: unique symbol = Symbol("facade");

/** The model: `Model` is its public face (`../facade.ts`), and only `createModel()` and the facade make one. */
export class ModelCore extends EventTarget implements Model {
  readonly #m: Parts;

  constructor(given: PlaygroundOptions) {
    super();
    const facade = (new.target as { [FACADE]?: () => Facade })[FACADE]?.();
    // Its own keys, read once, as they come in: nothing on `Object.prototype` is an option.
    const options = withLineFeeds(own(given));
    // What the reader chose before stands over what the page says (D191).
    Object.assign(options, preferences());
    checkSession(options.session);
    // The kernel reads it again as it opens (D160): what is none throws here, not later.
    if (options.variant !== undefined) checkVariant(options.variant);
    const me: Parts = {
      model: this,
      options,
      packages: packageIndex(options.base),
      id: ++nextId,
      disposed: false,
      session: new SessionState(),
      document: new DocumentState(options),
      outputs: new OutputsState(options),
      attach: new AttachState(),
      tokens: new TokensState(),
      state: new SnapshotState(),
      hosts: new HostsState(facade?.rows),
    };
    this.#m = me;
    startSnapshot(me, facade?.empty);
    // The reader typed in a field: an edit, as one of the code is (D171).
    this.addEventListener("playground-input", () => resetStands(me));
    trackSince(this, () => me.document.since);
    me.hosts.disposers.push(onPreference((change) => this.update(change)));
    chooseLanguage(me);
    me.hosts.disposers.push(
      () => me.session.offLanguage?.call(this),
      // What Run says of the package follows the page's settings until its first start (D160).
      onConfigure(() => {
        refresh(me);
        void speak(me);
      }),
    );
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
    // What the options declare loads with the playground; the first run waits for it.
    void loadWanted(me);
  }

  static {
    optionsOf = (model) => featureOptions(model.#m);
  }

  /**
   * Changes what a page may change on a live playground (`PlaygroundUpdate`): where edits are
   * kept (a new `storageKey` loads that key's program at once), `share`, `start`, `label`,
   * `runTimeout`, `readOnly`, `editor`, `disable`, `keymap`, `wrap`, `live`, `argv`, `inputs`, `session`
   * (the next run names it), `locale` (the titles; the next start tells the worker).
   * `readOnly`, `wrap` and `editor` change the editor in place (D114: the selection, scroll and
   * history stay; a higher rung loads its chunk now, a lower one keeps the text); the editor is made
   * again for `label` and `disable`.
   */
  update(given: PlaygroundUpdate): void {
    // Its own keys, read once: nothing on `Object.prototype` is a change.
    const changes = own(given);
    checkSession(changes.session);
    const options = this.#m.options as unknown as Record<string, unknown>;
    const editorOnes = ["label", "disable", "shown"];
    let rebuild = false;
    for (const [key, value] of Object.entries(changes)) {
      if (value === undefined) delete options[key];
      else options[key] = value;
      if (editorOnes.includes(key)) rebuild = true;
    }
    // The text after the code is drawn in the editor only while it is shown (D197).
    if ("after" in changes && this.#m.options.shown?.includes("after")) rebuild = true;
    if ("live" in changes) this.live = changes.live ?? "shown";
    if ("keymap" in changes) void this.#m.attach.editor?.setKeymap(changes.keymap ?? "default");
    if ("readOnly" in changes || "editor" in changes)
      this.#m.attach.editor?.setReadOnly(readOnly(this.#m));
    if ("wrap" in changes) this.#m.attach.editor?.setWrap?.(changes.wrap === true);
    if ("editor" in changes) rungChanged(this.#m);
    if ("locale" in changes) chooseLanguage(this.#m);
    void loadWanted(this.#m);
    const host = this.#m.attach.host;
    if (rebuild && this.#m.attach.editor && host) {
      this.#m.document.code = this.code;
      this.detach();
      void this.attach(host);
    }
    refresh(this.#m, true);
  }

  get ready(): Promise<void> {
    return this.#m.session.ready;
  }

  get packages(): PackageIndex {
    return this.#m.packages;
  }

  get language(): LanguageInfo | undefined {
    return language(this.#m);
  }

  get outputs(): readonly OutputDecl[] {
    return this.#m.session.conn?.package.manifest.outputs ?? [];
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

  /** The same function for the model's life, so `useSyncExternalStore(pg.subscribe, pg.getSnapshot)` works. */
  readonly getSnapshot = (): ModelSnapshot => this.#m.state.store.get();

  get snapshot(): ModelSnapshot {
    return this.#m.state.store.get();
  }

  select<T>(pick: (snapshot: ModelSnapshot) => T): Selection<T> {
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
    const editor = this.#m.attach.editor;
    return editor ? lineFeeds(editor.text()) : this.#m.document.code;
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

  loadText(text: string, options: { provenance?: "site" | "foreign" } = {}): void {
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
    const { tests } = withLineFeeds({ tests: value || undefined });
    if (tests === this.#m.document.tests) return;
    this.#m.document.tests = tests;
    if (tests === undefined) delete this.#m.options.tests;
    else this.#m.options.tests = tests;
    // What answered the old tests says nothing of these (D193).
    invalidate(
      this.#m,
      this.outputs.filter((o) => o.tests).map((o) => o.id),
    );
    void loadWanted(this.#m);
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
    return this.#m.session.conn?.package.manifest.id;
  }

  get dependsOn(): readonly (Model | string)[] {
    return this.#m.document.declared;
  }

  /** The session its runs share: the `session` option (D145). */
  get session(): string | undefined {
    return this.#m.options.session;
  }

  set dependsOn(value: readonly (Model | string)[]) {
    this.#m.document.declared = [...value];
    // The cells it builds on are what the `cells` feature follows.
    touched(this.#m);
  }

  applyChanges(
    changes: readonly TextChange[],
    options: { provenance?: "reader" | "foreign" } = {},
  ): void {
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

  shown(output: string): () => void {
    return shown(this.#m, output);
  }

  output(id: string): OutputSnapshot {
    return snapshotOf(this.#m, id);
  }

  /** The output's last run: the step it reports while it runs, when it began and who asked (for a status line). */
  progressOf(id: string): RunProgress {
    const o = this.#m.outputs.outs.get(id);
    return {
      ...(o?.step === undefined ? {} : { step: o.step }),
      ...(o?.startedAt === undefined ? {} : { since: o.startedAt }),
      ...(o?.run === undefined ? {} : { by: o.run.by }),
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

  /**
   * Tells the playground where the states of its proof, which a build wrote (D199), are: while the
   * code is the one they were computed from, a step is answered from them and starts no engine.
   * The source is the page's `<template data-states>`; the `steps` feature checks it, and what it
   * names, when it first reads them.
   */
  publish(source: StatesSource): void {
    this.#m.hosts.published = {
      source: Object.freeze({ ...source }),
      code: this.#m.document.original,
    };
  }

  activate(options: { by?: By } = {}): Promise<void> {
    return activate(this.#m, options);
  }

  async preload(stage: PreloadStage): Promise<boolean> {
    return (await preload(this.#m, stage)).ready;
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

  stop(output?: string): void {
    // A listener given as it stands (`onclick = pg.stop`) passes its event, which names no output.
    if (output !== undefined && typeof output !== "string")
      throw new TypeError("stop(output): the id of an output, or nothing to stop every run");
    stopRuns(this.#m, output);
  }

  release(): void {
    this.stop();
    // The engine stops once every playground that holds it has given it up.
    this.#m.session.conn?.release();
  }

  async reset(options: { by?: By } = {}): Promise<void> {
    const l = this.#m.session.conn;
    stopRuns(this.#m, undefined, true);
    // This playground's session (D145). Without one there is nothing of its own in the worker to
    // forget, and the others' sessions are not its to end (D98).
    const session = sessionName(this.#m);
    if (l && l.state.kind === "ready" && session !== undefined)
      await l.call(METHOD.reset, { session }).catch(() => {});
    clearOutputs(this.#m);
    const { document } = this.#m;
    const { original, provenance, beforeReset: earlier } = document;
    const code = this.code;
    resetCode(this.#m, own(options).by);
    // What this Reset replaced can be put back at once (D171). One that changed nothing leaves an
    // earlier one's as it was.
    const replaced = this.code !== code;
    const before: BeforeReset = (!replaced && earlier) || { code, provenance, undos: [] };
    if (replaced || earlier) document.beforeReset = before;
    const given = [...this.#m.hosts.hooks.reset].map((reset) => {
      try {
        return reset();
      } catch (error) {
        return Promise.reject(error);
      }
    });
    before.undos.push(...given);
    // The code was the page's already, but not the reader's input.
    if (!replaced && this.code === original && given.some((undo) => typeof undo === "function"))
      document.beforeReset = before;
    touched(this.#m);
    await Promise.all(given);
    touched(this.#m);
  }

  async undoReset(options: { by?: By } = {}): Promise<boolean> {
    const { document } = this.#m;
    const before = document.beforeReset;
    if (!before || this.#m.disposed) return false;
    try {
      // Whose the text was is what was kept beside it, never looked up: a stranger's stays theirs.
      putText(this.#m, before.code, before.provenance, own(options).by);
    } finally {
      // An editor threw, or an extension of the site's kept the text out: it can still be undone.
      if (this.code !== before.code) {
        document.beforeReset = before;
        touched(this.#m);
      }
    }
    if (this.code !== before.code) return false;
    // The last taken away is the first put back, each by itself: one that throws, or whose feature
    // still waits for something, holds up no other.
    const given = before.undos
      .reverse()
      .map(async (undo) =>
        typeof undo === "function" ? undo() : (await undo?.catch(() => undefined))?.(),
      );
    touched(this.#m);
    await Promise.all(given);
    return true;
  }

  undo(): boolean {
    const history = this.#m.attach.editor?.history;
    if (!history?.undoable || this.readOnly) return false;
    history.undo();
    return true;
  }

  redo(): boolean {
    const history = this.#m.attach.editor?.history;
    if (!history?.redoable || this.readOnly) return false;
    history.redo();
    return true;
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

  /** How much editor the playground has (D114), as the snapshot's `editorRung`. */
  get editorRung(): EditorRung {
    return editorRung(this.#m);
  }

  /**
   * Makes the code editable (D118): clears `readOnly` and, from the `none` rung, raises it to
   * `options.editor`, else `configure({ defaults: { editor } })`, else `full`, loading the editor
   * only then. The Edit control's press; a site may call it too.
   */
  edit(options: { editor?: EditorRung } = {}): void {
    edit(this.#m, options);
    void loadWanted(this.#m);
  }

  /**
   * The grammar's tokens of the code: empty until the highlighter's chunk has loaded (the first
   * call starts it, and the listeners hear when it is there; D112). The same array until the code
   * changes.
   */
  tokens(): readonly Token[] {
    return tokens(this.#m);
  }

  // ---- the editor

  /**
   * The editor goes into `host`; `defer` only says where, and it loads when first needed. `lines`
   * are those of the static code the page shows in `host` on `none` (D152), and `page` is where the
   * playground is in the page (D205), as `Model.attach`.
   */
  attach(
    host: HTMLElement,
    options: { defer?: boolean; editor?: EditorFactory; lines?: StaticLines; page?: Node } = {},
  ): Promise<void> {
    return attach(this.#m, host, options);
  }

  detach(): void {
    detach(this.#m);
  }

  /** Switches the key bindings of this editor (the `keymap` attribute); the reader's own choice is the control's. */
  setKeymap(keymap: Keymap): void {
    this.#m.options.keymap = keymap;
    void this.#m.attach.editor?.setKeymap(keymap);
    publish(this.#m);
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
   * built-in feature (`cellsFeature`, …) gets the core's port and the model's internals too; a
   * third party's gets `FeatureHost` and nothing more, and its name has a dot (`acme.grader`).
   */
  use<Api>(feature: Feature<Api>): Api {
    return use(this.#m, feature);
  }

  /**
   * The API of the feature `name`. A built-in one (a row of the core's table,
   * `../features/table.ts`) is installed first if it is not, importing its chunk now; a model
   * that came from `createModel()` has no table and rejects: it takes `use(feature)`. A site's
   * feature (a name with a dot) is the one `use()` installed, else a `TypeError`.
   */
  feature<N extends keyof FeatureApis>(name: N): Promise<FeatureApis[N]> {
    return feature(this.#m, name);
  }

  /**
   * Hears every event the playground dispatches, the framework's (`playground-…`) and a site's
   * feature's (a name with a dot): the element forwards them with it. Returning `false` cancels a
   * cancelable one for the feature that dispatched it.
   */
  onEvent(listener: PlaygroundEventListener): Disposer;
  onEvent(listener: PlaygroundEventDetailListener): Disposer;
  onEvent(listener: PlaygroundEventForwarder): Disposer;
  onEvent(
    listener: PlaygroundEventListener | PlaygroundEventDetailListener | PlaygroundEventForwarder,
  ): Disposer {
    const listeners = this.#m.hosts.listeners;
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }

  /** Also hands an event the model made (`fire`, a feature's `emit`) to `onEvent`'s listeners, after the DOM's. */
  override dispatchEvent(event: Event): boolean {
    super.dispatchEvent(event);
    if (!heard(this.#m, event)) event.preventDefault();
    return !event.defaultPrevented;
  }

  /** The API of the feature `name` if it is installed, else nothing (it does not load it). */
  installed<N extends keyof FeatureApis>(name: N): FeatureApis[N] | undefined {
    return this.#m.hosts.features.get(name) as FeatureApis[N] | undefined;
  }

  /** Settles once the features this model started loading are in (a failed one is not waited for twice). */
  whenInstalled(): Promise<void> {
    return installed(this.#m);
  }

  dispose(): void {
    if (this.#m.disposed) return;
    this.#m.disposed = true;
    // The site may give it to another playground: the one that takes this one's place, say.
    if (this.provenance === "foreign") foreignTexts.add(this.code);
    clearTimeout(this.#m.outputs.changeTimer);
    clearTimeout(this.#m.outputs.typingTimer);
    clearTimeout(this.#m.document.prefixTimer);
    this.#m.document.beforeReset = undefined;
    this.#m.document.offCell?.call(this);
    this.#m.document.offCell = undefined;
    stopRuns(this.#m, undefined, true);
    this.#m.attach.stopWaiting?.call(this);
    this.#m.session.offEngine?.call(this);
    // The code stays what the reader typed: `onDispose` hooks read it after the editor is gone.
    if (this.#m.attach.editor) {
      this.#m.document.code = this.code;
      editorIs(this.#m, undefined);
    }
    this.#m.attach.editor?.destroy();
    this.#m.attach.editor = undefined;
    for (const run of this.#m.hosts.disposers.splice(0).reverse()) run();
    unnameAll(this.#m);
    // After the editor and the session closed their document through it.
    this.#m.session.conn?.close();
    refresh(this.#m, true);
    this.#m.state.store.dispose();
  }
}

if (typeof Symbol.dispose === "symbol")
  Object.defineProperty(ModelCore.prototype, Symbol.dispose, {
    value(this: ModelCore) {
      this.dispose();
    },
    configurable: true,
    writable: true,
  });

/** Makes the model core: no feature is installed (`use()` installs one, D117). */
export function createModel(options: PlaygroundOptions): Model {
  return new ModelCore(options);
}
