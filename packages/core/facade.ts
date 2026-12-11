/**
 * The facade (docs/plan.md D117): `createPlayground()` gives today's whole interface, every
 * documented method and snapshot key, over the model core (`./model/model.ts`). A method that
 * belongs to a feature loads it; a bundler that imports `createModel` instead holds the core
 * and the features it names. The core's own members come from `Model`.
 */

import { type By, type CatalogView, siteSettings } from "../kernel/index.ts";
import type { RangeInput } from "../data/snapshot.ts";
import type { OutputDecl, Position, Range } from "../protocol/index.ts";
import type { Use } from "./cells.ts";
import type { TextChange } from "./changes.ts";
import type { EditorFactory, Keymap } from "./editor.ts";
import type { Token } from "./highlight.ts";
import { type FeatureLoaders, Model } from "./model/model.ts";
import type {} from "./features/lsp.ts";
import type {} from "./features/share.ts";
import type {} from "./features/examples.ts";
import type {} from "./features/marks.ts";
import type {} from "./features/diff.ts";
import type {} from "./features/cells.ts";
import type {} from "./features/remote.ts";
import type {} from "./features/autorun.ts";
import type {} from "./features/degradations.ts";
import type {} from "./features/input.ts";
import type {} from "./features/argv.ts";
import type {} from "./features/stored.ts";
import type { LineDiff } from "./diff.ts";
import type {
  CodeAction,
  CodeLocation,
  CodeRange,
  CompletionItem,
  Diagnostic,
  DocumentHighlight,
  EditorRung,
  FoldingRange,
  Hover,
  InlayHint,
  ItemsDetail,
  LanguageInfo,
  Live,
  LoadMode,
  ModelSnapshot,
  OutputSnapshot,
  Phase,
  PlaygroundEventMap,
  PlaygroundOptions,
  PlaygroundSnapshot,
  PlaygroundState,
  Run,
  RunOptions,
  RunResult,
  SignatureHelp,
} from "./model/types.ts";
import { type Capabilities, NO_CAPABILITIES } from "./queries/capabilities.ts";
import type { Provenance } from "./storage.ts";
import type { Selection } from "./store.ts";

export type { Manifest, Probe } from "../protocol/index.ts";
export { checkItem } from "../protocol/index.ts";
export { codeRangesOverlap } from "./code-range.ts";
export * from "./model/types.ts";

export interface Playground extends EventTarget {
  readonly language: LanguageInfo | undefined;
  /** The package is loaded; rejects with a `PlaygroundError`. */
  readonly ready: Promise<void>;
  readonly state: PlaygroundState;
  /** Immutable; the same object until something changes. Also `getSnapshot()`. */
  readonly snapshot: PlaygroundSnapshot;
  readonly phase: Phase;
  readonly load: LoadMode;
  readonly outputs: readonly OutputDecl[];
  /**
   * The features the package's worker named at `initialize` (D84, `WORKER_FEATURES`);
   * none until the server has started, and none for a package that names none.
   */
  readonly workerFeatures: readonly string[];
  readonly diagnostics: readonly Diagnostic[];
  readonly selection: CodeRange;
  /** Set: the host's write, silent. */
  code: string;
  /**
   * Who wrote the code (D105). Foreign code (a share link, another user's program, a
   * collaborator's `applyChanges`) is foreign until `reset()` or the reader's edit; the
   * site's `run()` of it fails with `foreign-code` until the reader has pressed Run on it.
   */
  readonly provenance: Provenance;
  /**
   * Whether what the outputs show comes from foreign code (the composed document, its cells
   * included) or a foreign package: a view the site wrote never draws such items (D109, D124).
   */
  readonly foreign: boolean;
  setup: string | undefined;
  prelude: string | undefined;
  tests: string | undefined;
  /** The name this playground has as a cell (D92). */
  readonly id: string | undefined;
  /**
   * The cells that this one builds on (D92): models, or ids looked up among the cells of its root.
   * Their documents come before its own, in dependency order, each once; a change in one marks
   * this one's outputs stale. A cycle, a dependency in another language or an id with no cell
   * fails a run with `dependency-cycle`, `dependency-language` or `dependency-missing`.
   */
  dependsOn: readonly (Playground | string)[];
  /** The cells it builds on that exist now, as `snapshot.uses`. */
  readonly uses: readonly Use[];
  /** Whether the reader cannot edit: `readOnly`, or the `none` rung, which implies it (D114). */
  readonly readOnly: boolean;
  /**
   * Makes the code editable (D118): clears `readOnly` and, from the `none` rung, raises it to
   * `options.editor`, else `configure({ defaults: { editor } })`, else `full`, loading the editor
   * only then. The Edit control's press; a site may call it too.
   */
  edit(options?: { editor?: EditorRung }): void;
  /** Which `change` and `demand` outputs stay current; setting it produces what became live. */
  live: Live;
  /** The catalogue this playground's package comes from: its renderers, frames and messages. */
  readonly catalog: CatalogView;
  applyChanges(changes: readonly TextChange[], options?: { as?: "host" | "reader" }): void;
  /**
   * Puts `text` in the editor as the site's own: its provenance is `page`, or `foreign` where the
   * site says the text is not its own (a stranger's program it fetched). `code =` is `loadText(text)`.
   */
  loadText(text: string, options?: { provenance?: "page" | "foreign" }): void;
  insertText(text: string, options?: { at?: "cursor" | "end" }): Promise<boolean>;
  /** Starts the engine and the language server; no output. `by`: the press of an Activate control (D115). */
  activate(options?: { by?: By }): Promise<void>;
  run(outputs?: string | readonly string[], options?: RunOptions): Run;
  /** An item's button (D115: `by` is the press that caused it; a foreign document needs a press on a control that names the act). */
  act(
    output: string,
    item: string,
    action: string,
    args?: unknown,
    options?: { by?: By },
  ): Promise<RunResult>;
  /**
   * Registers an element that names the remote's host (D115): a press through it, connected,
   * visible and showing the host, may send code to the site's remote; with `question`, it is the
   * blocking question's button, the only agreement a foreign document takes. The function
   * returned unregisters it. Nothing without a remote.
   */
  nameRemoteHost(element: Element, options?: { question?: boolean }): () => void;
  /** Ends runs, keeps the engine. */
  cancel(output?: string): void;
  /** Ends runs and lets go of the engine. */
  stop(): void;
  reset(): Promise<void>;
  /** Always answers: status `idle` before anything ran. */
  output(id: string): OutputSnapshot;
  /** The playground's own current snapshot of that output, when `snapshot` is it and not stale. */
  isLive(snapshot: string | OutputSnapshot | ItemsDetail): boolean;
  isStale(snapshot: OutputSnapshot | ItemsDetail): boolean;
  seed(snapshots: OutputSnapshot | readonly OutputSnapshot[]): void;
  hover(at: number | Position, options?: { part?: "setup" | "prelude" }): Promise<Hover | null>;
  inlayHints(range?: RangeInput): Promise<InlayHint[]>;
  /** What the server answers now. */
  readonly capabilities: Capabilities;
  /**
   * The server's diagnostics for the document as it is now: once it publishes
   * for this version, or one second after the last change from a server that
   * gives no version.
   */
  diagnosticsSettled(): Promise<readonly Diagnostic[]>;
  /** The queries below need the `full` editor rung and a server that answers; without, they give nothing (null, `[]`, `false`, 0). */
  complete(at: number | Position): Promise<CompletionItem[]>;
  signatureHelp(at: number | Position): Promise<SignatureHelp | null>;
  definition(at: number | Position): Promise<CodeLocation[]>;
  references(
    at: number | Position,
    options?: { includeDeclaration?: boolean },
  ): Promise<CodeLocation[]>;
  highlights(at: number | Position): Promise<DocumentHighlight[]>;
  foldingRanges(): Promise<FoldingRange[]>;
  codeActions(range: RangeInput, options?: { only?: readonly string[] }): Promise<CodeAction[]>;
  /** Applies a fix as the reader's edit; false when the code changed since it was offered. */
  applyCodeAction(action: CodeAction): Promise<boolean>;
  /** Formats the code, or `range` of it, as the reader's edit; true when applied (or already formatted). */
  format(options?: { range?: RangeInput }): Promise<boolean>;
  /** Renames the symbol at `at`; the number of edits applied (0: refused). */
  rename(at: number | Position, newName: string): Promise<number>;
  /**
   * Opens the editor's own box for a request that needs the reader's input, at the cursor: the
   * new name of a rename, or the list of code actions. False without the `full` editor, a
   * server that offers it, or in a read-only editor (D94).
   */
  command(name: "rename" | "code-actions"): Promise<boolean>;
  tokens(): readonly Token[];
  mark(ranges: readonly RangeInput[] | null, options?: { scroll?: boolean }): void;
  /** What hovering an output marks (an item's range); `null` clears. */
  link(ranges: readonly RangeInput[] | null, options?: { scroll?: boolean }): void;
  /**
   * The lines of output `a` against output `b`, each an output's id or a snapshot of one
   * (`snapshot.pinned` holds the pinned ones): a line diff of what the items say as text (D90).
   */
  diff(a: string | OutputSnapshot, b: string | OutputSnapshot): Promise<LineDiff>;
  /** Holds the output's result as it is now, to compare later ones with (`snapshot.pinned`); `false` lets it go. */
  pin(output: string, pinned?: boolean): Promise<void>;
  readonly marked: readonly CodeRange[];
  readonly linked: readonly CodeRange[];
  /** The place under the pointer in the editor, as an empty range. */
  readonly hovered: CodeRange | undefined;
  /** Lines of hidden code (setup, prelude, terminators) before the reader's code, as the package sees the document now. */
  readonly firstLine: number;
  /** An item's range (a place in the document the package saw) in code terms. */
  toCodeRange(range: Range, options?: { firstLine?: number }): CodeRange;
  /** The package's examples. */
  examples(): Promise<{ name: string; code: string }[]>;
  /** The editor goes into `host` (its shadow root); `defer` only says where, and it loads when first needed. */
  attach(host: HTMLElement, options?: { defer?: boolean; editor?: EditorFactory }): Promise<void>;
  detach(): void;
  focus(options?: FocusOptions & { at?: "start" | "end" }): void;
  flush(): Promise<void>;
  clearStored(): Promise<void>;
  shareLink(): Promise<string>;
  /** The step a running output reports and when it began, for a status line. */
  progressOf(output: string): { step?: string; since?: number };
  /** Switches the editor's key bindings. */
  setKeymap(keymap: Keymap): void;
  /** Switches to the program kept under `key`; where none is, to `fallback`, which is saved only once the reader edits it. */
  openKey(key: string, fallback: string): Promise<void>;
  /** Changes what a page may change on a live playground: `storageKey` (loads that key's program), `share`, `start`, `label`, `runTimeout`, `readOnly`, `editor`, `disable`, `keymap`, `live`, `storage`, `markers`, `bands`, `removed`. */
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
  ): void;
  /** A view shows this output: it stays current while live (`live="shown"`). Returns the release. */
  follow(output: string): () => void;
  /**
   * `listener` is called with nothing after a change, once per microtask at
   * most. The function is the same for the model's life.
   */
  readonly subscribe: (listener: () => void) => () => void;
  getSnapshot(): PlaygroundSnapshot;
  /** One part of the snapshot, identical while that part does not change. */
  select<T>(pick: (snapshot: PlaygroundSnapshot) => T): Selection<T>;
  dispose(): void;
  addEventListener<K extends keyof PlaygroundEventMap>(
    type: K,
    listener: (event: PlaygroundEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void;
}

/**
 * The built-in features by their names in `modules.ts`, each its own chunk: a bundler sees
 * one `import()` per feature, and a reader downloads one when a method or an option needs it.
 */
const LOADERS = {
  "paidia.site": (m: Model, o: PlaygroundOptions) =>
    import("./site-features.ts").then((x) => x.installSiteFeatures(m, o)),
  lsp: () => import("./features/lsp.ts").then((m) => m.lsp),
  storage: () => import("./features/stored.ts").then((m) => m.storage),
  share: () => import("./features/share.ts").then((m) => m.share),
  examples: () => import("./features/examples.ts").then((m) => m.examples),
  marks: () => import("./features/marks.ts").then((m) => m.marks),
  diff: () => import("./features/diff.ts").then((m) => m.diff),
  remote: () => import("./features/remote.ts").then((m) => m.remote),
  cells: () => import("./features/cells.ts").then((m) => m.cells),
  autorun: () => import("./features/autorun.ts").then((m) => m.autorun),
  degradations: () => import("./features/degradations.ts").then((m) => m.degradations),
  input: () => import("./features/input.ts").then((m) => m.input),
  argv: () => import("./features/argv.ts").then((m) => m.argv),
} as FeatureLoaders;

/** The snapshot keys of the features, empty until one is installed. */
const EMPTY = {
  marked: [],
  linked: [],
  hovered: undefined,
  bands: [],
  pinned: {},
  uses: [],
  usesError: undefined,
  diagnostics: [],
  capabilities: NO_CAPABILITIES,
  degraded: [],
  input: {},
};

/**
 * The playground: the model core with every documented method. A feature's methods load the
 * feature (`loadFeature`) and call it; its snapshot keys are there from the start, empty.
 */
class PlaygroundFacade extends Model implements Playground {
  readonly #options: PlaygroundOptions;
  readonly #ready: Promise<void>;

  constructor(options: PlaygroundOptions) {
    super(options, { loaders: LOADERS, empty: EMPTY });
    this.#options = options;
    // The site's features (D124): checked and installed by a chunk only a page with some loads.
    if (siteSettings.features.length > 0)
      void this.loadFeature("paidia.site" as never).catch(() => {});
    // What the page's options declare loads with the playground, and the first run waits for it.
    if (this.#stores()) void this.loadFeature("storage").catch(() => {});
    if (options.share) void this.loadFeature("share").catch(() => {});
    // A cell that builds on others: its document is more than its own code (D92).
    if ((options.dependsOn?.length ?? 0) > 0) void this.loadFeature("cells").catch(() => {});
    // A remote the page names: its unknown name is an error state from the start (D93).
    if (options.remote !== undefined && options.remote !== "off")
      void this.loadFeature("remote").catch(() => {});
    // Marks, bands or deleted lines the page declares are drawn from the first frame (D90).
    if (options.bands || options.removed?.length || options.markers?.length)
      void this.loadFeature("marks").catch(() => {});
    // The page marked it `autorun` (D123): the only playgrounds that load the feature.
    if (options.autorun) void this.loadFeature("autorun").catch(() => {});
    // The page's own `argv` reaches a run; with `inputs` the `input` feature holds it (D91).
    if (options.argv && !options.inputs) void this.loadFeature("argv").catch(() => {});
    // After the package: a package with a worker on the site's remote loads that feature.
    this.#ready = super.ready.then(() => this.whenInstalled());
    // A rejection nobody reads is not an unhandled one: `ready` is what reports it.
    this.#ready.catch(() => {});
  }

  /** The page asked for the reader's edits to be kept. */
  #stores(): boolean {
    const storage = this.#options.storage;
    return storage !== undefined && storage !== "none";
  }

  /** The package is loaded and the features the page's options name are installed. */
  override get ready(): Promise<void> {
    return this.#ready;
  }

  override update(changes: Parameters<Model["update"]>[0]): void {
    super.update(changes);
    if ("markers" in changes || "bands" in changes || "removed" in changes)
      void this.loadFeature("marks").then((f) => f.configure());
    if ("storage" in changes || "storageKey" in changes)
      void this.loadFeature("storage").then((f) => f.updated(changes));
  }

  override get snapshot(): PlaygroundSnapshot {
    return super.snapshot as PlaygroundSnapshot;
  }

  override getSnapshot(): PlaygroundSnapshot {
    return super.getSnapshot() as PlaygroundSnapshot;
  }

  override select<T>(pick: (snapshot: PlaygroundSnapshot) => T): Selection<T> {
    return super.select(pick as (snapshot: ModelSnapshot) => T);
  }

  // ---- storage and share
  async flush(): Promise<void> {
    if (this.#stores()) await (await this.loadFeature("storage")).flush();
  }
  async clearStored(): Promise<void> {
    if (this.#stores()) await (await this.loadFeature("storage")).clearStored();
  }
  async openKey(key: string, fallback: string): Promise<void> {
    await (await this.loadFeature("storage")).openKey(key, fallback);
  }
  async shareLink(): Promise<string> {
    return (await this.loadFeature("share")).shareLink();
  }

  async examples() {
    return (await this.loadFeature("examples")).list();
  }

  nameRemoteHost(element: Element, options?: { question?: boolean }): () => void {
    let off: (() => void) | undefined;
    let gone = false;
    // Nothing without a remote: the feature is in once the package is, if it has one.
    void this.ready.then(
      async () => {
        if (gone || !this.hasFeature("remote")) return;
        off = (await this.loadFeature("remote")).nameRemoteHost(element, options);
      },
      () => {},
    );
    return () => {
      gone = true;
      off?.();
    };
  }

  // ---- cells
  get uses(): readonly Use[] {
    return this.snapshot.uses;
  }
  override get dependsOn(): readonly (Playground | string)[] {
    return super.dependsOn;
  }
  override set dependsOn(value: readonly (Playground | string)[]) {
    super.dependsOn = value;
    if (value.length > 0) void this.loadFeature("cells").catch(() => {});
  }

  // ---- marks
  // Paid for by use: the feature is fetched by the first call that marks or links, or the first
  // read of what is marked, linked or hovered (an item with ranges reads them). A call made
  // before it is in waits for it; after, it is as synchronous as it always was.
  #readMarks(): void {
    if (!this.installed("marks")) void this.loadFeature("marks").catch(() => {});
  }
  get marked(): readonly CodeRange[] {
    this.#readMarks();
    return this.snapshot.marked;
  }
  get linked(): readonly CodeRange[] {
    this.#readMarks();
    return this.snapshot.linked;
  }
  get hovered(): CodeRange | undefined {
    this.#readMarks();
    return this.snapshot.hovered;
  }
  mark(ranges: readonly RangeInput[] | null, options?: { scroll?: boolean }): void {
    const marks = this.installed("marks");
    if (marks) marks.mark(ranges, options);
    else void this.loadFeature("marks").then((f) => f.mark(ranges, options));
  }
  link(ranges: readonly RangeInput[] | null, options?: { scroll?: boolean }): void {
    const marks = this.installed("marks");
    if (marks) marks.link(ranges, options);
    else void this.loadFeature("marks").then((f) => f.link(ranges, options));
  }

  // ---- diff
  async diff(a: string | OutputSnapshot, b: string | OutputSnapshot): Promise<LineDiff> {
    return (await this.loadFeature("diff")).diff(a, b);
  }
  async pin(output: string, pinned = true): Promise<void> {
    (await this.loadFeature("diff")).pin(output, pinned);
  }

  // ---- lsp
  get diagnostics(): readonly Diagnostic[] {
    return this.snapshot.diagnostics;
  }
  get capabilities(): Capabilities {
    return this.snapshot.capabilities;
  }
  async hover(at: number | Position, options?: { part?: "setup" | "prelude" }) {
    return (await this.loadFeature("lsp")).hover(at, options);
  }
  async inlayHints(range?: RangeInput) {
    return (await this.loadFeature("lsp")).inlayHints(range);
  }
  async diagnosticsSettled() {
    return (await this.loadFeature("lsp")).diagnosticsSettled();
  }
  async complete(at: number | Position) {
    return (await this.loadFeature("lsp")).complete(at);
  }
  async signatureHelp(at: number | Position) {
    return (await this.loadFeature("lsp")).signatureHelp(at);
  }
  async definition(at: number | Position) {
    return (await this.loadFeature("lsp")).definition(at);
  }
  async references(at: number | Position, options?: { includeDeclaration?: boolean }) {
    return (await this.loadFeature("lsp")).references(at, options);
  }
  async highlights(at: number | Position) {
    return (await this.loadFeature("lsp")).highlights(at);
  }
  async foldingRanges() {
    return (await this.loadFeature("lsp")).foldingRanges();
  }
  async codeActions(range: RangeInput, options?: { only?: readonly string[] }) {
    return (await this.loadFeature("lsp")).codeActions(range, options);
  }
  async applyCodeAction(action: CodeAction) {
    return (await this.loadFeature("lsp")).applyCodeAction(action);
  }
  async format(options?: { range?: RangeInput }) {
    return (await this.loadFeature("lsp")).format(options);
  }
  async rename(at: number | Position, newName: string) {
    return (await this.loadFeature("lsp")).rename(at, newName);
  }
  async command(name: "rename" | "code-actions") {
    return (await this.loadFeature("lsp")).command(name);
  }
}

/** Makes a playground. Nothing is fetched until it is asked for, apart from the package's manifest and grammar. */
export function createPlayground(options: PlaygroundOptions): Playground {
  return new PlaygroundFacade(options);
}
