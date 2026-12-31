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

import { notLoaded } from "../../data/not-loaded.ts";
import type { PreloadStage } from "../../data/preload.ts";
import type { CodeRange, ItemsDetail, OutputSnapshot, RunResult } from "../../data/snapshot.ts";
import type { StatesSource } from "../../data/states.ts";
import { type By, type PackageIndex, packageIndex, onConfigure } from "../../kernel/index.ts";
import { own } from "../../protocol/freeze.ts";
import { METHOD, type OutputDecl, type Range } from "../../protocol/index.ts";
import { CELL, type Cell, cellsOf } from "../cells.ts";
import type { TextChange } from "../changes.ts";
import { codeRangeOf, firstLineOf, toCodeRange as toCode } from "../code-range.ts";
import { lineFeeds } from "../dedent.ts";
import type { EditorAdapter, EditorFactory } from "../editor.ts";
import type { Model } from "../facade.ts";
import { foreignTexts } from "../foreign-texts.ts";
import type {} from "../features/input.ts";
import type { Token } from "../highlight.ts";
import { checkOptions, keep, same } from "../options.ts";
import { onPreference, preferences } from "../preferences.ts";
import { trackOpened } from "../opened.ts";
import { trackBeside } from "../pressed-for.ts";
import { trackKnown } from "../runs.ts";
import type { Provenance } from "../storage.ts";
import type { Selected } from "../store.ts";
import { tell } from "../tell.ts";
import {
  applyChanges,
  type BeforeReset,
  besideCode,
  DocumentState,
  documentLayout,
  hadBefore,
  hasWork,
  insertText,
  loadText,
  pageCode,
  prefixNow,
  prefixSoon,
  putText,
  reopen,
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
  remakeEditor,
  rungChanged,
} from "./editor-attach.ts";
import { disposedError } from "./errors.ts";
import { byOf } from "../given.ts";
import type { LoadableFeature } from "../features/table.ts";
import type { Disposer, Feature, FeatureApis } from "./feature.ts";
import {
  begin,
  feature,
  hasFeatures,
  HostsState,
  heard,
  installed,
  loadWanted,
  optionsChanged,
  use,
} from "./hosts.ts";
import {
  act,
  changeArgs,
  awaited,
  clearOutputs,
  pageOutputs,
  invalidate,
  showing,
  isCurrent,
  isStale,
  knownNow,
  liveNow,
  OutputsState,
  produceDue,
  run,
  runsNow,
  seed,
  sessionName,
  snapshotOf,
  stopRuns,
} from "./outputs.ts";
import type { Parts } from "./parts.ts";
import { activate, language, loadPackage, preload, SessionState, unnameAll } from "./session.ts";
import { AgainState, askAgain, missed, onItsWay, unwatchMissed } from "./again.ts";
import { wraps } from "./aids.ts";
import { trackSource } from "./source.ts";
import { trackNotCome } from "../not-come.ts";
import { trackWait } from "./wait.ts";
import { chooseLanguage, speak } from "./speech.ts";
import { refresh, SnapshotState, startSnapshot, touched } from "./state.ts";
import { TokensState, tokens } from "./tokens.ts";
import type {
  EditorRung,
  LanguageInfo,
  Live,
  RunProgress,
  LoadMode,
  ModelSnapshot,
  PlaygroundOptions,
  PlaygroundState,
  PlaygroundUpdate,
  Run,
  RunOptions,
  ActOptions,
  StaticLines,
} from "./types.ts";

let nextId = 0;

export { packageCame } from "./wait.ts";

/** The hidden texts of the program: an empty one is none. */
const HIDDEN = ["setup", "prelude", "tests"] as const;

/** What a playground that builds on no cell builds on: the same list at each read. */
const NO_CELLS: readonly string[] = Object.freeze([]);

/**
 * Options or changes as the model keeps them, checked (`../options.ts`): the caller's own keys, read
 * once (nothing on `Object.prototype` is an option), a copy of each list and of what it holds (the
 * page's own may change afterwards), and each line break of a text as `\n` (D38).
 */
function taken<T extends PlaygroundOptions | PlaygroundUpdate>(
  call: Parameters<typeof checkOptions>[0],
  given: T,
): T {
  if (typeof given !== "object" || given === null)
    throw new TypeError(`${call}(): expected an object of options`);
  const options = own(given);
  keep(call, options as Record<string, unknown>);
  checkOptions(call, options);
  withLineFeeds(options);
  for (const text of HIDDEN) if (options[text] === "") options[text] = undefined;
  return options;
}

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
    // What the reader chose before stands over what the page says (D191).
    const call = facade ? "createPlayground" : "createModel";
    const options = Object.assign(taken(call, given), preferences());
    const me: Parts = {
      model: this,
      options,
      packages: packageIndex(options.base),
      id: ++nextId,
      disposed: false,
      session: new SessionState(),
      document: new DocumentState(options),
      outputs: new OutputsState(),
      attach: new AttachState(),
      tokens: new TokensState(),
      state: new SnapshotState(),
      hosts: new HostsState(facade?.rows),
      again: new AgainState(),
    };
    this.#m = me;
    startSnapshot(me, facade?.empty);
    // The reader typed in a field: an edit, as one of the code is (D171).
    this.addEventListener("playground-input", () => resetStands(me));
    trackSource(this, {
      since: () => me.document.since,
      foreignPackage: () => me.session.conn?.packageProvenance === "foreign",
      rules: () => me.session.conn?.package.manifest,
      runs: (output, any) => !me.disposed && runsNow(me, output, any),
      runFor: (outputs, check, options) => run(me, outputs, { by: "site", ...options }, check),
    });
    trackKnown(this, () => knownNow(me));
    trackOpened(this, {
      now: () => me.document.opened,
      set: (opened) => reopen(me, opened),
      work: () => (me.document.hostOwned === true ? undefined : hasWork(me)),
      had: (work) => hadBefore(me, work),
    });
    const made = { ...options };
    trackBeside(this, { first: () => besideCode(me, made), now: () => besideCode(me) });
    trackNotCome(this, (ask, what, error) => {
      me.again.views.add(ask);
      missed(me, notLoaded(what, error));
      if (!me.disposed) refresh(me);
    });
    trackWait(this, () => {
      askAgain(me);
      return awaited(me, undefined, undefined);
    });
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
    loadPackage(me);
    if (options.id)
      me.document.offCell = (options.cells ?? cellsOf()).register(options.id, this[CELL]);
    // What the options declare loads with the playground; the first run waits for it.
    onItsWay(me, [loadWanted(me)]);
  }

  /**
   * Changes options of a live playground (`PlaygroundUpdate`, D220), in this order: the values, what
   * the core makes of them, then the features (`onOptions`). `code` is the page's own text (the code is
   * it, as after `code = …`, and Reset brings it back from then on). A new `storageKey` loads that key's
   * program at once; the next run names a new `session`; `locale` changes the titles, and the next
   * start tells the worker. `readOnly`, `wrap` and `editor` change the editor in place (D114: the
   * selection, scroll and history stay; a higher rung loads its chunk now, a lower one keeps the
   * text), and so do `setup` and `prelude`; the editor is made again for `label`, `disable`, `shown` and the
   * text after the code where it is shown.
   */
  update(given: PlaygroundUpdate): void {
    const me = this.#m;
    const changes = taken("update", given);
    // Before anything changes: a model that began has the features its options ask for.
    if (me.hosts.begun) hasFeatures(me, { ...me.options, ...changes });
    const options = me.options as unknown as Record<string, unknown>;
    const changed = new Set<keyof PlaygroundUpdate>();
    // With other `args` or `inputs` the outputs may have other parameters (D252, D255).
    changeArgs(me, () => {
      for (const [name, value] of Object.entries(changes)) {
        const key = name as keyof PlaygroundUpdate;
        if (same(key, options[key], value)) continue;
        if (value === undefined) delete options[key];
        else options[key] = value;
        changed.add(key);
      }
    });
    const named = new Set(Object.keys(changes));
    for (const heard of me.hosts.hooks.named) heard(named);
    const some = (...names: (keyof PlaygroundUpdate)[]) => names.some((name) => changed.has(name));
    // Also a text that the option already had: the code may have changed since.
    if ("code" in changes) pageCode(me, changes.code ?? "");
    // What answered the old tests says nothing of these (D193).
    if (some("tests"))
      invalidate(
        me,
        this.outputs.filter((o) => o.tests).map((o) => o.id),
      );
    if (some("live") && this.live !== "none") queueMicrotask(() => produceDue(me));
    if (some("keymap")) void me.attach.editor?.setKeymap?.(me.options.keymap ?? "default");
    if (some("readOnly", "editor")) me.attach.editor?.setReadOnly(readOnly(me));
    if (some("wrap")) me.attach.editor?.setWrap?.(wraps(me));
    if (some("editor")) rungChanged(me);
    // Also one that is the page's language now: from here on it does not follow the page.
    if ("locale" in changes) chooseLanguage(me);
    void optionsChanged(me, changed);
    const before = some("setup", "prelude");
    const { editor } = me.attach;
    // An editor holds these in its document or its frame; the text after the code only while it is
    // shown (D197).
    if (
      some("label", "disable", "shown") ||
      (before && !editor?.setPrefix) ||
      (some("afterCode") && me.options.shown?.includes("after"))
    )
      remakeEditor(me);
    else if (before) {
      // In place: the reader keeps their Undo, the cursor and where they scrolled to.
      prefixSoon(me);
      prefixNow(me);
    }
    touched(me, true);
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

  select<T>(pick: (snapshot: ModelSnapshot) => T): Selected<T> {
    return this.#m.state.store.select(pick);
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
    return this.#m.options.setup;
  }

  get prelude(): string | undefined {
    return this.#m.options.prelude;
  }

  get tests(): string | undefined {
    return this.#m.options.tests;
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
    return this.#m.options.dependsOn ?? NO_CELLS;
  }

  /** The session its runs share: the `session` option (D145). */
  get session(): string | undefined {
    return this.#m.options.session;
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

  /** Which outputs stay current (`live`). */
  get live(): Live {
    return liveNow(this.#m);
  }

  showing(output: string): () => void {
    return showing(this.#m, output);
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
      ...(o?.live ? { live: true } : {}),
      ...(o?.quiet === undefined ? {} : { quiet: true }),
    };
  }

  isStale(snapshot: OutputSnapshot | ItemsDetail): boolean {
    return isStale(this.#m, snapshot);
  }

  isCurrent(snapshot: string | OutputSnapshot | ItemsDetail): boolean {
    return isCurrent(this.#m, snapshot);
  }

  seed(given: OutputSnapshot | readonly OutputSnapshot[]): () => void {
    return seed(this.#m, given);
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

  activate(options?: { by?: By }): Promise<void> {
    return activate(this.#m, options);
  }

  async preload(stage: PreloadStage): Promise<boolean> {
    return (await preload(this.#m, stage)).ready;
  }

  run(outputs?: string | readonly string[], options?: RunOptions): Run {
    return run(this.#m, outputs, options);
  }

  act(options: ActOptions): Promise<RunResult> {
    return act(this.#m, options);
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

  async reset(options?: { by?: By }): Promise<void> {
    const by = byOf("reset", options);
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
    const { code, byEdit, opened } = document;
    resetCode(this.#m, by);
    pageOutputs(this.#m);
    // What this Reset replaced can be put back at once (D171). One that changed nothing leaves an
    // earlier one's as it was.
    const replaced = this.code !== code;
    const before: BeforeReset = (!replaced && earlier) || {
      code,
      provenance,
      byEdit,
      opened,
      undos: [],
    };
    if (replaced || earlier) document.beforeReset = before;
    const given = [...this.#m.hosts.hooks.reset].map((reset) => reset());
    before.undos.push(...given);
    // The code was the page's already, but not the reader's input, or an example's parts.
    if (
      !replaced &&
      this.code === original &&
      (opened.example !== undefined || given.some((undo) => typeof undo === "function"))
    )
      document.beforeReset = before;
    touched(this.#m);
    await Promise.all(given);
    touched(this.#m);
  }

  async undoReset(options?: { by?: By }): Promise<boolean> {
    const by = byOf("undoReset", options);
    const { document } = this.#m;
    const before = document.beforeReset;
    if (!before || this.#m.disposed) return false;
    try {
      // Whose the text was is what was kept beside it, never looked up: a stranger's stays theirs.
      putText(this.#m, before.code, before.provenance, by, before.byEdit, before.opened);
    } finally {
      // An editor threw, or an extension of the site's kept the text out: it can still be undone.
      if (this.code !== before.code) {
        document.beforeReset = before;
        touched(this.#m);
      }
    }
    if (this.code !== before.code) return false;
    // The last taken away is the first put back, each by itself: one whose feature still waits for
    // something holds up no other.
    const given = before.undos
      .reverse()
      .map(async (undo) => (typeof undo === "function" ? undo() : (await undo)?.()));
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
  async attach(
    host: HTMLElement,
    options: { defer?: boolean; editor?: EditorFactory; lines?: StaticLines; page?: Node } = {},
  ): Promise<void> {
    begin(this.#m);
    await attach(this.#m, host, options);
  }

  detach(): void {
    detach(this.#m);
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
   * feature's (a name with a dot): the element forwards them with it. `event.preventDefault()`
   * cancels a cancelable one for the feature that dispatched it.
   */
  onEvent(listener: (event: CustomEvent) => void): Disposer {
    const listeners = this.#m.hosts.listeners;
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }

  /** Also hands an event the model made (`fire`, a feature's `emit`) to `onEvent`'s listeners, after the DOM's. */
  override dispatchEvent(event: Event): boolean {
    super.dispatchEvent(event);
    heard(this.#m, event);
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

  /**
   * Whatever an editor or a listener of the page's throws, all of it is done: the engine is let go.
   * `ready` and every later call that answers with a promise reject with one `PlaygroundError` (`cancelled`).
   */
  dispose(): void {
    if (this.#m.disposed) return;
    this.#m.disposed = true;
    // The site may give it to another playground: the one that takes this one's place, say.
    if (this.provenance === "foreign") foreignTexts.add(this.code);
    foreignTexts.hold(this.#m.document, false);
    clearTimeout(this.#m.outputs.changeTimer);
    clearTimeout(this.#m.outputs.typingTimer);
    clearTimeout(this.#m.document.prefixTimer);
    this.#m.document.beforeReset = undefined;
    this.#m.document.offCell?.call(this);
    this.#m.document.offCell = undefined;
    const { again, attach, document, hosts, session, state } = this.#m;
    session.ready = Promise.reject(disposedError());
    session.ready.catch(() => {});
    tell([
      () => stopRuns(this.#m, undefined, true),
      () => attach.stopWaiting?.call(this),
      () => again.offOnline?.call(this),
      () => unwatchMissed(this.#m),
      () => session.offEngine?.call(this),
      // The code stays what the reader typed: `onDispose` hooks read it after the editor is gone.
      () => {
        if (attach.editor) document.code = this.code;
      },
      () => attach.editor && editorIs(this.#m, undefined),
      () => attach.editor?.destroy(),
      () => {
        attach.editor = undefined;
      },
      () => tell(hosts.disposers.splice(0).reverse()),
      () => unnameAll(this.#m),
      // After the editor and the session closed their document through it.
      () => session.conn?.close(),
      () => refresh(this.#m, true),
      () => state.store.dispose(),
    ]);
  }

  declare [Symbol.dispose]: () => void;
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
