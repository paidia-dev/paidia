/**
 * The playground, with no framework (docs/plan.md D69): an `EventTarget`
 * that holds the reader's code, its hidden parts, each output's snapshot and
 * the state of the package, the engine and the language server. The three
 * elements and the Solid components are faces of this one object, and a host
 * with no editor and no DOM may use it alone.
 *
 * - **Nothing starts by itself.** Only `activate()`, `run()`, `act()` and the
 *   reader's own actions start an engine. `hover()`, `inlayHints()`, `tokens()`
 *   and `diagnostics` answer from what runs.
 * - **Nothing hangs.** A method that needs the package waits for `ready` and
 *   rejects with its `PlaygroundError`; a wait for the engine or a restart is a
 *   named step with a deadline.
 * - **Positions are the reader's.** Every range that crosses this API is a
 *   `CodeRange` (./code-range.ts); items keep the package's document positions
 *   and a snapshot records `firstLine`.
 * - **Stale and live.** A snapshot is stale when the document it came from
 *   (setup, prelude and code, by `documentHash`; else its `code`) differs from
 *   the playground's. It is live when it is this playground's current snapshot
 *   of its output, from a run here, and not stale: only then do its buttons act.
 * - **What runs when** (`live`, protocol §5.1): `run` outputs on Run; `change`
 *   outputs 500 ms after the reader's edit while live; `demand` outputs once
 *   when they become live or the engine becomes ready while empty or stale.
 *
 * The editor loads on `attach()` (CodeMirror is a dynamic import, so a model
 * that never shows one never loads it). A `Launcher` (./sandbox.ts) is the one
 * place workers start.
 */
import {
  applyItems,
  checkItem,
  type CodeRange,
  composeChain,
  type Diagnostic as ProtocolDiagnostic,
  documentHash,
  isLocaleTag,
  type Item,
  type ItemsDetail,
  KINDS,
  type Manifest,
  type OutputDecl,
  type OutputSnapshot,
  type OutputStatus,
  PlaygroundError,
  type Position,
  PROTOCOL_VERSION,
  type Probe,
  type ProduceParams,
  type Range,
  type RangeInput,
  releasedRefs,
  type RunInfo,
  type RunResult,
  usedDocuments,
  validateSnapshot,
  type Fallback,
  type Role,
} from "../protocol/index.ts";
import { type Cell, CELL, type Cells, cellsOf, chainOf, type Use, usesOf } from "./cells.ts";
import type { Prefix } from "./prefix.ts";
import { applyTextChanges, diffText, type TextChange } from "./changes.ts";
import {
  codeRangesOverlap,
  codeRangeOf,
  type DocumentLayout,
  firstLineOf,
  resolveRange,
  toCodeRange as toCode,
  toDocumentRange,
} from "./code-range.ts";
import type { EditorAdapter, EditorFactory, EditorFeature, Keymap } from "./editor.ts";
import type { LspConnection, LspSession } from "./lsp-session.ts";
import { type Capabilities, NO_CAPABILITIES } from "./queries/capabilities.ts";
import { codeChanges } from "./queries/edits.ts";
import { render } from "./queries/markup.ts";
import type { Highlighter, Token } from "./highlight.ts";
import {
  type By,
  type CatalogView,
  catalog,
  type Connection,
  type DocumentSync,
  type EngineState,
  HOST_FEATURES_NAMED,
  open,
  type RunLimits,
  settings,
  type Why,
  type WhyDocument,
} from "../kernel/index.ts";
import { createStore, type Selection, type Store } from "./store.ts";
import {
  browserStorage,
  decodeProgram,
  encodeProgram,
  type Program,
  type Provenance,
  type Storage,
  webStorage,
} from "./storage.ts";

export type {
  CodeRange,
  RangeInput,
  OutputSnapshot,
  RunInfo,
  RunResult,
  ItemsDetail,
  Selection,
  Use,
};
export { PlaygroundError };

/** How much editor a playground has (D114). */
export type EditorRung = "none" | "basic" | "full";

/** `live`: which `change` and `demand` outputs stay current (protocol §5.1). */
export type Live = "shown" | "all" | "none" | readonly string[];

/** Where edits are kept: a name, or a `Storage` of the host's own. */
export type StorageOption = "none" | "local" | "session" | "indexeddb" | Storage;

/** A diagnostic in the reader's terms: the range is a `CodeRange`. */
export interface Diagnostic extends Omit<ProtocolDiagnostic, "range"> {
  range: CodeRange;
}

export interface Hover {
  /** The server's words as plain text, without code fences. */
  text: string;
  /** The same as HTML, made safe. */
  html: string;
  range?: CodeRange;
}

/** A completion the server offers at a place (D85). */
export interface CompletionItem {
  label: string;
  /** LSP's `CompletionItemKind`. */
  kind?: number;
  detail?: string;
  /** The server's documentation as plain text. */
  documentation?: string;
  insertText: string;
  filterText?: string;
  sortText?: string;
  /** The text `insertText` replaces, when the server says (in the reader's code). */
  range?: CodeRange;
}

export interface SignatureHelp {
  signatures: {
    label: string;
    documentation?: string;
    parameters: { label: string; documentation?: string }[];
    activeParameter?: number;
  }[];
  activeSignature: number;
  activeParameter: number;
}

/** A place the server points to: in this document (`own`, in code terms), or in another one it names. */
export type CodeLocation =
  | { own: true; uri: string; range: CodeRange }
  | { own: false; uri: string; range: Range };

export interface DocumentHighlight {
  range: CodeRange;
  kind: "text" | "read" | "write";
}

/** Lines in the reader's code, counted from 0. */
export interface FoldingRange {
  startLine: number;
  endLine: number;
  startCharacter?: number;
  endCharacter?: number;
  kind?: string;
}

/**
 * A fix the server offers, as the changes it makes to the reader's code. It
 * is for the code as it was when asked: `applyCodeAction` refuses it after
 * the code changed.
 */
export interface CodeAction {
  title: string;
  kind?: string;
  isPreferred?: boolean;
  changes: readonly TextChange[];
  /** The code the changes are against. */
  readonly code: string;
}

export interface InlayHint {
  /** In the reader's code. */
  position: Position;
  label: string;
  /** 1: a type, 2: a parameter. */
  kind?: number;
  paddingLeft?: boolean;
  paddingRight?: boolean;
}

export interface LanguageInfo {
  id: string;
  name: string;
  aliases: readonly string[];
  outputs: readonly OutputDecl[];
  /** What the first Run downloads, in bytes. */
  download: number;
  license: string;
}

export interface PlaygroundState {
  /** The manifest and the grammar. */
  package: "loading" | "loaded" | "failed";
  /** The editor is drawn. */
  editor: "none" | "ready";
  /** `starting`: the files are here and the workers start. */
  engine: "idle" | "loading" | "starting" | "ready" | "restarting" | "failed";
  /** `none`: the package has no language server. `starting`: workers run, `initialize` not yet answered. */
  server: "none" | "off" | "starting" | "ready" | "failed";
  /** While `engine` is `loading`. */
  progress?: { loaded: number; total: number };
  variant?: { runtime: "wasm" | "js"; fallback?: Fallback };
  /** Output ids. */
  running: readonly string[];
  stale: readonly string[];
  /** Why something is `failed`, or the engine restarted last. */
  error?: PlaygroundError;
  /** The site's remote, when this playground has one (D93). */
  remote?: RemoteState;
}

/**
 * This playground and the remote the site operates (D93): where its code runs, and whether the
 * reader has agreed that it goes there. Present only when the playground has a remote.
 */
export interface RemoteState {
  /** Its name in `configure({ remotes })`. */
  name: string;
  /** The remote's host, which the consent notice names. */
  host: string;
  /**
   * `unused`: the engine runs in the browser. `consent`: the next run sends the code to the
   * remote and the reader has not agreed (`asks` counts the presses that were held back).
   * `idle`: agreed, not connected. `connecting`, `queued` (`queued` places ahead),
   * `connected`; `refused`: the remote said no or went away (`error` says why; `retrySeconds`
   * when it asked to wait).
   */
  status: "unused" | "consent" | "idle" | "connecting" | "queued" | "connected" | "refused";
  /** While `consent`: how many presses of Run were held back for the reader's agreement. */
  asks?: number;
  /** While `queued`. */
  queued?: number;
  /** While `refused` in maintenance or for room: when to try again, in seconds. */
  retrySeconds?: number;
}

/** Where a playground is in its life (docs/plan.md D79). */
export type Phase = "static" | "mounted" | "active" | "running" | "ended";

/** When an attached host gets its editor (`attach()`). */
export type LoadMode = "visible" | "idle" | "click" | "eager";

/**
 * Everything a view draws, immutable: the same object until something changes
 * (`Object.is`), and every part that did not change keeps its identity.
 */
export interface PlaygroundSnapshot {
  /** Counts the changes of the snapshot. */
  readonly version: number;
  /**
   * `static`: no editor yet. `mounted`: a host is attached. `active`: the
   * engine is loading or ready. `running`: an output is being produced.
   * `ended`: disposed, or the engine let go after being used.
   */
  readonly phase: Phase;
  readonly code: string;
  /** Who wrote the code (D105): the site, the reader, or a foreign source (a share link, another user). */
  readonly provenance: Provenance;
  readonly setup: string | undefined;
  readonly prelude: string | undefined;
  readonly tests: string | undefined;
  /** The cells this one builds on that exist now (D92), in the order named. */
  readonly uses: readonly Use[];
  /** Why the cells it builds on cannot be joined (D92): a cycle, another language, a missing cell. */
  readonly usesError: { code: string; message: string } | undefined;
  readonly state: PlaygroundState;
  /** One entry per declared output, and per output a snapshot was given for. */
  readonly outputs: Readonly<Record<string, OutputSnapshot>>;
  /** The step a running output reports, and when it began. */
  readonly progress: Readonly<Record<string, { step?: string; since?: number }>>;
  readonly diagnostics: readonly Diagnostic[];
  /** What the language server answers now: every one false until it is ready (D85). */
  readonly capabilities: Capabilities;
  /** As of the last change: moving the caret alone does not notify. */
  readonly selection: CodeRange;
  readonly marked: readonly CodeRange[];
  readonly linked: readonly CodeRange[];
}

/**
 * A run: awaitable (it settles with the `RunResult`, as `run()` always did),
 * and an async iterable over the batches of items as they stream.
 */
export interface Run extends Promise<RunResult>, AsyncIterable<ItemsDetail> {
  readonly id: string;
  /** Ends this run; the promise settles with status `cancelled`. */
  cancel(): void;
}

export interface RunOptions {
  args?: unknown;
  /**
   * The reader's input text (D84), at most 1 MiB, for an output that `takes`
   * `stdin`; ignored by an output that does not.
   */
  stdin?: string;
  /**
   * The program's arguments (D84), at most 64 of 4 KiB, for an output that
   * `takes` `argv`; ignored by an output that does not.
   */
  argv?: readonly string[];
  /**
   * The reader's choices (D84): an option's id and one of its values' ids, for
   * the outputs that declare that option; others are left out. A value the
   * output does not declare fails the run with a `protocol` error.
   */
  options?: Readonly<Record<string, string>>;
  /** For an output that `needs` a range (default: the editor's selection). */
  range?: RangeInput;
  /** The limit per step, in ms (default: each output's own). */
  timeout?: number;
  signal?: AbortSignal;
  /**
   * Who asks (D115): the event that caused the call (`run(output, { by: event })`), or `"host"`
   * (default) for the site's own call. The kernel counts an event as the reader's only if it is a
   * trusted click, Enter, Space or Mod+Enter keydown, or `command` from a trusted click, younger
   * than 5 s, and used once; a foreign document runs only on a press of a control that names the
   * act. `"reader"` and `remote: true` are gone (a `TypeError` says so).
   */
  by?: By;
}

export interface PlaygroundOptions {
  /** A package id or alias. */
  language: string;
  /**
   * The language the page shows its interface in, as the view resolved it (D81):
   * given to the package's worker as LSP's `initialize.locale` (D84), by the
   * playground that starts the worker. Default none.
   */
  locale?: string;
  code?: string;
  setup?: string;
  prelude?: string;
  /** Tests run after the code, for a check output. */
  tests?: string;
  /**
   * This playground's name as a cell (D92): the other cells of its `cells` find it by this id.
   * Names are plain words (`[A-Za-z][\w-]*`); the last playground to take a name holds it.
   */
  id?: string;
  /**
   * The cells whose documents come before this one's (D92): models, or ids looked up in `cells`.
   * Running this cell runs their code first, in dependency order, each once, in the one document.
   */
  dependsOn?: readonly (Playground | string)[];
  /** The cells that `id` and `dependsOn` ids belong to (default: the page's; the element passes its root's). */
  cells?: Cells;
  /** Where the built directory is (default: `defaultBase()`). */
  base?: string;
  /** Playgrounds share an engine only within a scope (D63). */
  scope?: string;
  /**
   * Where this playground's code runs (D93): `"off"`, or the name of a remote in
   * `configure({ remotes })`; absent, the site's `default` remote if it set one. Another
   * string, a URL included, is the error `remote-unknown`.
   */
  remote?: string;
  live?: Live;
  /** This playground's name in share links: `#pg.<share>=…` fills it. Without it, none. */
  share?: string;
  storage?: StorageOption;
  /** Default `<pathname><search>#<share or id>`, which only the element knows: required with `storage`. */
  storageKey?: string;
  /** What starts the engine besides Run (D61). */
  start?: "run" | "edit" | "focus";
  /** The reader cannot edit. Live: the editor keeps its selection, scroll and history. */
  readOnly?: boolean;
  /**
   * How much editor the playground has (D114): `none` keeps the page's code as it is and
   * downloads no editor (read-only is implied), `basic` is CodeMirror alone, `full` (the
   * default) adds the language server's session and what it draws. Live (`update()`): raising
   * the rung loads its chunk then, lowering it keeps the text.
   */
  editor?: EditorRung;
  keymap?: Keymap;
  label?: string;
  disable?: readonly EditorFeature[];
  /** A ceiling for a whole `run()`, in ms (default none). */
  runTimeout?: number;
  /**
   * When `attach()` makes the editor (the elements pass what the page asks):
   * `eager` at once (default), `visible` when the host is on screen, `idle`
   * when the browser is, `click` on the first pointer or focus in the host.
   * `focus()` and anything that needs the editor load it at once.
   */
  load?: LoadMode;
}

export interface PlaygroundEventMap {
  "playground-state": CustomEvent<PlaygroundState>;
  "playground-change": CustomEvent<{ changes: TextChange[]; code: string; by: "reader" | "host" }>;
  "playground-items": CustomEvent<ItemsDetail>;
  "playground-diagnostics": CustomEvent<{ diagnostics: Diagnostic[] }>;
  "playground-link": CustomEvent<{ ranges: CodeRange[] | null; origin: "hover" | "mark" }>;
}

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
  tokens(): Token[];
  mark(ranges: readonly RangeInput[] | null, options?: { scroll?: boolean }): void;
  /** What hovering an output marks (an item's range); `null` clears. */
  link(ranges: readonly RangeInput[] | null, options?: { scroll?: boolean }): void;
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
  /** Changes what a page may change on a live playground: `storageKey` (loads that key's program), `share`, `start`, `label`, `runTimeout`, `readOnly`, `editor`, `disable`, `keymap`, `live`, `storage`. */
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
/** How long after a dependency's last change an editor that shows it is updated; a run waits for it. */
const USES_QUIET_MS = 300;
const SAVE_MS = 1000;
/** The limit for a step of starting the engine, which each progress report starts again. */
const START_STEP_MS = 60_000;

let nextId = 0;
let nextRun = 0;

function asError(error: unknown): PlaygroundError {
  if (error instanceof PlaygroundError) return error;
  return new PlaygroundError(
    "worker-failed",
    error instanceof Error ? error.message : String(error),
    {},
    { cause: error },
  );
}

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

function storageOf(option: StorageOption | undefined): Storage | undefined {
  if (option === undefined || option === "none") return undefined;
  // `?pg-storage=off` in the page's URL turns every kind off for that visit (for probes).
  if (typeof location !== "undefined" && /[?&]pg-storage=off(&|$)/.test(location.search))
    return undefined;
  if (typeof option === "object") return option;
  if (option === "indexeddb")
    return typeof indexedDB === "undefined" ? undefined : browserStorage();
  if (option === "local") return globalThis.localStorage ? webStorage() : undefined;
  if (option === "session")
    return globalThis.sessionStorage ? webStorage({ store: globalThis.sessionStorage }) : undefined;
  return undefined;
}

/** When each model's composed text last changed, for the cells that build on it (D115). */
const sinces = new WeakMap<object, () => number>();

export class PlaygroundModel extends EventTarget implements Playground {
  readonly #options: PlaygroundOptions;
  readonly #catalog: CatalogView;
  readonly #id = ++nextId;
  readonly #store: Store<PlaygroundSnapshot>;
  #everActive = false;
  readonly #original: string;
  #code: string;
  #setup: string | undefined;
  #prelude: string | undefined;
  #tests: string | undefined;
  // Cells that build on earlier cells (D92).
  readonly #cells: Cells;
  #declared: (Playground | string)[];
  #offCell: (() => void) | undefined;
  #offUses: (() => void)[] = [];
  /** What the dependencies contributed when last looked at; a change in it is a change of this cell. */
  #usesKey = "";
  #usesTimer: ReturnType<typeof setTimeout> | undefined;
  /** The host wrote the code: a stored or shared program never replaces it. */
  #hostOwned = false;
  /** Who wrote the code (D105), and how many times that changed: a consent is for one stretch. */
  #provenance: Provenance = "page";
  /** When (`performance.now()`) the composed text or its provenance last changed: a press before it admits nothing (D115). */
  #since = 0;
  #textKey = "";
  /** The composed text as of the last change and the one before it: the reader's typing carries the admission from one to the other. */
  #composed = "";
  #lastTyped = false;
  /** The kernel's connection to the engine (D111): admission happens inside it. */
  #conn: Connection | undefined;
  /** The connection is moving to the engine the code's provenance calls for (D105). */
  #placing: Promise<void> | undefined;
  #packageError: PlaygroundError | undefined;
  /** `remote` named a remote the site does not have (`remote-unknown`). */
  #remoteError: PlaygroundError | undefined;
  /** The presses held back until the reader agrees to send the code to the remote (D93). */
  #remoteAsks = 0;
  #state: PlaygroundState;
  #engineError: PlaygroundError | undefined;
  #offEngine: (() => void) | undefined;
  #disposed = false;
  readonly #ready: Promise<void>;
  /** Stored or shared code is looked up: the editor waits for it. */
  readonly #loaded: Promise<void>;
  readonly #outs = new Map<string, OutState>();
  readonly #controllers = new Map<string, AbortController>();
  readonly #follows = new Map<string, number>();
  #live: Live;
  #diagnostics: readonly Diagnostic[] = [];
  #marked: readonly CodeRange[] = [];
  #linked: readonly CodeRange[] = [];
  #hovered: CodeRange | undefined;
  // The editor.
  #host: HTMLElement | undefined;
  #editor: EditorAdapter | undefined;
  /** The site's own editor (`attach(host, { editor })`), else the built-in CodeMirror one. */
  #adapter: EditorFactory | undefined;
  #editorMaking: Promise<void> | undefined;
  /** The highlighter's module: a chunk of its own, loaded by the first `tokens()` or editor (D112). */
  /** The highlighter of the package being used, once its chunk, grammar and patterns are there (D112, D121). */
  #highlighter: Highlighter | undefined;
  #highlighting: Promise<Highlighter> | undefined;
  /** The package `#highlighting` is for: a package's grammar source is one function for its entry. */
  #highlightingFor: unknown;
  #offDiagnostics: (() => void) | undefined;
  #focusQueued: (FocusOptions & { at?: "start" | "end" }) | undefined;
  #nextBy: "host" | undefined;
  // The language server.
  /** Whether the language server's worker is wanted (D113): once it is, always. */
  #serverWanted = false;
  /** `activate()` was called: the model's queries need the server. */
  #activated = false;
  #session: LspSession | undefined;
  #sessionFor: Promise<LspConnection> | undefined;
  #offSession: (() => void) | undefined;
  #serverState: "off" | "starting" | "ready" | "failed" = "off";
  /** The document with no session (below the `full` rung): its version, and the text the worker last heard. */
  #headless: { version: number; text: string } | undefined;
  // Timers.
  #changeTimer: ReturnType<typeof setTimeout> | undefined;
  #saveTimer: ReturnType<typeof setTimeout> | undefined;
  #pendingSave = false;
  #storage: Storage | undefined;
  #pageListeners: (() => void) | undefined;
  #running = new Set<string>();
  #serial = 0;
  #examples: Promise<{ name: string; code: string }[]> | undefined;
  #lastSeen = "";

  constructor(options: PlaygroundOptions) {
    super();
    this.#options = options;
    const set = settings();
    // The remote is the site's: a name of its `configure({ remotes })`, never a URL (D93).
    const remote = options.remote;
    if (remote !== undefined && remote !== "off" && !set.remotes.includes(remote))
      this.#remoteError = new PlaygroundError(
        "remote-unknown",
        `remote ${JSON.stringify(remote)} is not one of this site's remotes: name one that configure({ remotes }) holds, or "off"`,
      );
    this.#catalog = catalog(options.base);
    this.#original = options.code ?? "";
    this.#code = this.#original;
    this.#setup = options.setup;
    this.#prelude = options.prelude;
    this.#tests = options.tests;
    this.#cells = options.cells ?? cellsOf();
    this.#declared = [...(options.dependsOn ?? [])];
    this.#live = options.live ?? "shown";
    this.#state = {
      package: "loading",
      editor: "none",
      engine: "idle",
      server: "off",
      running: [],
      stale: [],
    };
    this.#storage = storageOf(options.storage);
    this.#store = createStore<PlaygroundSnapshot>(this.#buildSnapshot());
    sinces.set(this, () => this.#since);
    const loadingPackage = this.#connectEngine().then(
      () => {},
      (error: unknown) => {
        this.#packageError = asError(error);
        this.#refresh();
        throw this.#packageError;
      },
    );
    // A rejection nobody reads is not an unhandled one: `ready` is what reports it.
    loadingPackage.catch(() => {});
    this.#ready = loadingPackage;
    this.#loaded = this.#loadStored().then(() => {});
    this.#watchPage();
    if (options.id) this.#offCell = this.#cells.register(options.id, this.#asCell);
    this.#watchUses();
  }

  /** Saves at once when the page becomes hidden, and on `pagehide`: the last events a page reliably sees. */
  #watchPage(): void {
    if (this.#pageListeners || !this.#storage || typeof document === "undefined") return;
    const hidden = () => {
      if (document.visibilityState === "hidden") void this.flush();
    };
    const leave = () => void this.flush();
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", leave);
    this.#pageListeners = () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", leave);
    };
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
      >
    >,
  ): void {
    const options = this.#options as unknown as Record<string, unknown>;
    const editorOnes = ["label", "disable"];
    let rebuild = false;
    for (const [key, value] of Object.entries(changes)) {
      if (value === undefined) delete options[key];
      else options[key] = value;
      if (editorOnes.includes(key)) rebuild = true;
    }
    if ("live" in changes) this.live = changes.live ?? "shown";
    if ("keymap" in changes) void this.#editor?.setKeymap(changes.keymap ?? "default");
    if ("readOnly" in changes || "editor" in changes) this.#editor?.setReadOnly(this.#readOnly());
    if ("editor" in changes) this.#rungChanged();
    if ("storage" in changes) {
      this.#storage = storageOf(changes.storage);
      this.#pageListeners?.();
      this.#pageListeners = undefined;
      this.#watchPage();
    }
    if ("storageKey" in changes) {
      // What the reader typed under the old key is written there, then the new key is read.
      void this.flush().then(() => this.#loadStored(true));
    }
    const host = this.#host;
    if (rebuild && this.#editor && host) {
      this.#code = this.#editor.text();
      this.detach();
      void this.attach(host);
    }
    this.#refresh();
  }

  // ---- the package and the engine

  /** A connection to the package's engine for this playground's document and provenance. */
  #openConnection(follows?: Connection): Promise<Connection> {
    const o = this.#options;
    const id = this.#id;
    return open(o.language, {
      ...(o.base === undefined ? {} : { base: o.base }),
      ...(o.scope === undefined ? {} : { scope: o.scope }),
      // An unknown remote is this playground's error state; its package still loads (D93).
      ...(this.#remoteError
        ? { remote: "off" }
        : o.remote === undefined
          ? {}
          : { remote: o.remote }),
      trust: this.#trust(),
      uri: (manifest) => `playground:///${id}/main${manifest.extensions[0] ?? ""}`,
      ...(follows ? { follows } : {}),
    });
  }

  /**
   * Connects to the engine the code's provenance calls for: foreign code runs at the default
   * sandbox in an engine of its own whenever the page's sandbox lowers anything (D105), and
   * never meets the page's engine. `from` is the connection being left: its consents carry over.
   */
  async #connectEngine(from?: Connection): Promise<void> {
    let conn = from ?? (await this.#openConnection());
    while (!this.#disposed && (conn === from || !conn.suits(this.#trust()))) {
      const next = await this.#openConnection(conn);
      if (conn !== from) conn.close();
      conn = next;
    }
    if (this.#disposed) {
      if (conn !== from) conn.close();
      return;
    }
    this.#bind(conn);
  }

  #bind(conn: Connection): void {
    this.#conn = conn;
    for (const entry of this.#named) {
      entry.off?.();
      entry.off = conn.names(entry.element, { question: entry.question });
    }
    this.#offEngine = conn.onState((s) => this.#engineChanged(conn, s));
    this.#engineChanged(conn, conn.state);
  }

  /** Moves the code to the engine its provenance calls for, when that changed. */
  #placeEngine(): void {
    const current = this.#conn;
    if (!current || this.#disposed || this.#placing || current.suits(this.#trust())) return;
    this.#offEngine?.();
    this.#offEngine = undefined;
    this.#dropConnection();
    current.close();
    const placing = this.#connectEngine(current).catch(() => {});
    this.#placing = placing;
    void placing.then(() => {
      if (this.#placing === placing) this.#placing = undefined;
      // The provenance moved again while the connection opened.
      this.#placeEngine();
    });
  }

  /** The connection, once no move to another engine is under way. */
  async #placed(): Promise<Connection> {
    while (this.#placing) await this.#placing;
    return this.#conn as Connection;
  }

  /** The engine's connection is gone: a new activation makes a new one. */
  #dropConnection(): void {
    this.#headless = undefined;
    this.#closeSession();
    this.#editor?.setServer(null);
  }

  #engineChanged(conn: Connection, s: EngineState): void {
    if (this.#disposed) return;
    if (s.kind === "restarting") this.#engineError = asError(new Error(s.reason));
    if (s.kind === "failed") this.#engineError = asError(conn.failure ?? new Error(s.reason));
    if (s.kind === "ready" || s.kind === "idle") {
      if (s.kind === "idle") this.#engineError = undefined;
    }
    if (s.kind !== "ready") {
      this.#serverState = s.kind === "restarting" ? "starting" : "off";
      if (s.kind === "idle") {
        // The engine stopped: the connection is gone, a new activation makes a new one.
        this.#dropConnection();
      }
    } else {
      void this.#connect(conn).catch(() => {});
      queueMicrotask(() => this.#produceDue());
    }
    this.#refresh();
  }

  get ready(): Promise<void> {
    return this.#ready;
  }

  get catalog(): CatalogView {
    return this.#catalog;
  }

  get language(): LanguageInfo | undefined {
    const conn = this.#conn;
    if (!conn) return undefined;
    return {
      id: conn.manifest.id,
      name: conn.manifest.name,
      aliases: conn.manifest.aliases,
      outputs: conn.manifest.outputs,
      download: conn.downloadOf(this.#roles()).bytes,
      license: conn.manifest.license,
    };
  }

  get outputs(): readonly OutputDecl[] {
    return this.#conn?.manifest.outputs ?? [];
  }

  get workerFeatures(): readonly string[] {
    return this.#conn?.negotiated.worker ?? [];
  }

  get state(): PlaygroundState {
    return this.#state;
  }

  #computeState(): PlaygroundState {
    const l = this.#conn;
    const engine = l?.state;
    const hasServer = l ? this.#hasServer(l) : true;
    const kind = engine?.kind ?? "idle";
    const server: PlaygroundState["server"] = !l
      ? "off"
      : !hasServer
        ? "none"
        : kind === "failed"
          ? "failed"
          : kind === "ready"
            ? this.#serverState
            : this.#serverState === "starting" && kind === "restarting"
              ? "starting"
              : "off";
    const staleIds = [...this.#outs.keys()].filter((id) => this.#isStaleOut(id));
    const error = this.#packageError ?? this.#remoteError ?? this.#engineError;
    const remote = this.#remoteState();
    const variant =
      engine?.kind === "ready" && l
        ? ({
            runtime: l.download.runtime.includes("js") ? "js" : "wasm",
            ...(engine.fallbackInfo ? { fallback: engine.fallbackInfo } : {}),
          } as const)
        : undefined;
    return {
      package: this.#packageError ? "failed" : l ? "loaded" : "loading",
      editor: this.#editor ? "ready" : "none",
      engine: kind,
      server,
      ...(engine?.kind === "loading"
        ? { progress: { loaded: engine.loaded, total: engine.total } }
        : {}),
      ...(variant ? { variant } : {}),
      running: [...this.#running],
      stale: staleIds,
      ...(error ? { error } : {}),
      ...(remote ? { remote } : {}),
    };
  }

  /** Whether the code may go to the remote: the site said so for its readers, or this one did (D93, D115). */
  #remoteConsented(): boolean {
    return this.#conn?.consented ?? false;
  }

  /** The engine would start a worker on the remote, and the reader has not agreed (for this text, if it is foreign). */
  #remoteBlocked(conn: Connection | undefined = this.#conn): boolean {
    return conn !== undefined && conn.remoteWorkers.length > 0 && !conn.consented;
  }

  /** Elements named for the remote's host, kept to be registered again when the connection moves. */
  readonly #named = new Set<{
    element: Element;
    question: boolean;
    off: (() => void) | undefined;
  }>();

  nameRemoteHost(element: Element, options: { question?: boolean } = {}): () => void {
    const entry = {
      element,
      question: options.question === true,
      off: this.#conn?.names(element, { question: options.question === true }),
    };
    this.#named.add(entry);
    return () => {
      entry.off?.();
      this.#named.delete(entry);
    };
  }

  #remoteState(): RemoteState | undefined {
    const l = this.#conn;
    const remote = l?.remote;
    if (!l || !remote) return undefined;
    const base = { name: remote.name, host: remote.host };
    if (l.remoteWorkers.length === 0) return { ...base, status: "unused" };
    if (!this.#remoteConsented())
      return {
        ...base,
        status: "consent",
        ...(this.#remoteAsks > 0 ? { asks: this.#remoteAsks } : {}),
      };
    const engine = l.state;
    switch (engine.kind) {
      case "ready":
        return { ...base, status: "connected" };
      case "loading":
      case "restarting":
        return { ...base, status: "connecting" };
      case "starting":
        return engine.queued !== undefined && engine.queued > 0
          ? { ...base, status: "queued", queued: engine.queued }
          : { ...base, status: "connecting" };
      case "failed": {
        const failure: unknown = l.failure;
        return failure instanceof PlaygroundError && failure.code.startsWith("remote-")
          ? {
              ...base,
              status: "refused",
              ...("retrySeconds" in failure && typeof failure.retrySeconds === "number"
                ? { retrySeconds: failure.retrySeconds }
                : {}),
            }
          : { ...base, status: "idle" };
      }
      default:
        return { ...base, status: "idle" };
    }
  }

  /** Recomputes the state; tells the listeners and, if the state changed, the `playground-state` listeners. */
  #refresh(): void {
    const next = this.#computeState();
    const seen = JSON.stringify(next, (_k, v: unknown) =>
      v instanceof PlaygroundError ? v.toJSON() : v,
    );
    const changed = seen !== this.#lastSeen;
    this.#lastSeen = seen;
    this.#state = next;
    this.#publish();
    if (changed) this.#fire("playground-state", next);
  }

  /** Tells the listeners something besides the state changed. */
  #touched(): void {
    this.#trackText();
    this.#refresh();
  }

  #fire(type: keyof PlaygroundEventMap, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  // ---- the snapshot

  readonly subscribe = (listener: () => void): (() => void) => this.#store.subscribe(listener);

  getSnapshot(): PlaygroundSnapshot {
    return this.#store.get();
  }

  get snapshot(): PlaygroundSnapshot {
    return this.#store.get();
  }

  select<T>(pick: (snapshot: PlaygroundSnapshot) => T): Selection<T> {
    return this.#store.select(pick);
  }

  get phase(): Phase {
    return this.#store.get().phase;
  }

  get load(): LoadMode {
    return this.#options.load ?? "eager";
  }

  #phase(): Phase {
    if (this.#disposed) return "ended";
    if (this.#running.size > 0) return "running";
    if (this.#state.engine !== "idle") {
      this.#everActive = true;
      return "active";
    }
    if (this.#everActive) return "ended";
    return this.#host || this.#editor ? "mounted" : "static";
  }

  #buildSnapshot(): Omit<PlaygroundSnapshot, "version"> {
    const ids = new Set<string>([...this.outputs.map((o) => o.id), ...this.#outs.keys()]);
    const outputs: Record<string, OutputSnapshot> = {};
    const progress: Record<string, { step?: string; since?: number }> = {};
    for (const id of ids) {
      outputs[id] = this.#snapshotOf(id);
      if (this.#running.has(id)) progress[id] = this.progressOf(id);
    }
    return {
      phase: this.#phase(),
      code: this.code,
      provenance: this.#provenance,
      setup: this.#setup,
      prelude: this.#prelude,
      tests: this.#tests,
      uses: this.uses,
      usesError: this.#usesError,
      state: this.#state,
      outputs,
      progress,
      diagnostics: this.#diagnostics,
      capabilities: this.capabilities,
      selection: this.selection,
      marked: this.#marked,
      linked: this.#linked,
    };
  }

  /** Commits the model's parts as a snapshot, and notifies once per microtask. */
  #publish(): void {
    this.#store.commit(this.#buildSnapshot());
    // A change the snapshot does not carry (`label`, `readOnly`) still tells the listeners.
    this.#store.touch();
  }

  // ---- the document

  get code(): string {
    return this.#editor?.text() ?? this.#code;
  }

  get provenance(): Provenance {
    return this.#provenance;
  }

  /**
   * The composed document's provenance: its most foreign part (D109 row 8, D115). The cells it
   * builds on count, so a page cell that builds on a link's code runs where that code does.
   */
  #trust(): Provenance {
    if (this.#provenance === "foreign") return "foreign";
    for (const c of this.#chain().cells)
      if (c !== this.#asCell && (c as unknown as Playground).provenance === "foreign")
        return "foreign";
    return this.#provenance;
  }

  /** When the composed text, or what it builds on, last changed: the latest over the cells. */
  #sinceNow(): number {
    let latest = this.#since;
    for (const c of this.#chain().cells)
      latest = Math.max(latest, sinces.get((c as unknown as { [CELL]: object })[CELL])?.() ?? 0);
    return latest;
  }

  /**
   * Notes that the composed text or its provenance may have changed: `since` becomes now when it
   * did. Gives the text before and after, for the admission the reader's typing carries.
   */
  #trackText(): { before: string; after: string } {
    const doc = this.#document();
    const key = JSON.stringify([doc.text, this.#provenance]);
    const before = this.#composed;
    if (key !== this.#textKey) {
      this.#textKey = key;
      this.#composed = doc.text;
      this.#since = performance.now();
    }
    return { before, after: this.#composed };
  }

  /** Records who wrote the code now; the snapshot follows. */
  #provenanceIs(provenance: Provenance): void {
    if (this.#provenance === provenance) return;
    this.#provenance = provenance;
    this.#trackText();
    this.#placeEngine();
    this.#touched();
  }

  /** The reader typed here: foreign text stays foreign (D115), any other becomes theirs. */
  #readerWrote(): void {
    if (this.#provenance !== "foreign") this.#provenanceIs("reader");
  }

  set code(value: string) {
    this.loadText(value);
  }

  loadText(text: string, options: { provenance?: "page" | "foreign" } = {}): void {
    const next = String(text);
    const as = options.provenance ?? "page";
    if (as !== "page" && as !== "foreign")
      throw new TypeError(
        `loadText(text, { provenance }): "page" or "foreign", not ${JSON.stringify(as)}`,
      );
    this.#hostOwned = true;
    // The site wrote all of it, unless it says the text is not its own, or it sets the foreign
    // text it already holds (`code = code` keeps `foreign`, D115).
    if (as === "foreign" || (this.#provenance === "foreign" && next === this.code))
      this.#provenanceIs("foreign");
    else this.#provenanceIs("page");
    this.#conn?.dropCarry();
    if (this.#editor) this.#editor.applyRemote(diffText(this.#editor.text(), next));
    else {
      this.#code = next;
      this.#documentChanged(true);
    }
  }

  get setup(): string | undefined {
    return this.#setup;
  }
  set setup(value: string | undefined) {
    this.#hidden({ setup: value || undefined });
  }
  get prelude(): string | undefined {
    return this.#prelude;
  }
  set prelude(value: string | undefined) {
    this.#hidden({ prelude: value || undefined });
  }
  get tests(): string | undefined {
    return this.#tests;
  }
  set tests(value: string | undefined) {
    this.#tests = value || undefined;
    this.#refresh();
  }

  /** The hidden parts changed: an editor holds them in its document, so it is made again. */
  #hidden(parts: { setup?: string | undefined; prelude?: string | undefined }): void {
    if ("setup" in parts) this.#setup = parts.setup;
    if ("prelude" in parts) this.#prelude = parts.prelude;
    this.#remakeEditor();
    this.#refresh();
  }

  /** An editor holds the hidden parts in its document: a new one is made with the code as it is. */
  #remakeEditor(): void {
    const host = this.#host;
    if (this.#editor && host) {
      this.#code = this.#editor.text();
      this.detach();
      void this.attach(host);
    }
  }

  get #layout(): DocumentLayout {
    return {
      setup: this.#setup?.replace(/\n$/, ""),
      prelude: this.#prelude?.replace(/\n$/, ""),
      terminator: this.#conn?.manifest.document?.terminator,
      usesLines: this.#document().usesLines,
      code: this.code,
    };
  }

  // ---- cells that build on earlier cells (D92)

  /** This model as the other cells read it. */
  get #asCell(): Cell {
    return this as unknown as Cell;
  }

  get [CELL](): Cell {
    return this.#asCell;
  }

  get id(): string | undefined {
    return this.#options.id;
  }

  /** The accessible name of the editor, as the cells that build on this one call it. */
  get label(): string | undefined {
    return this.#options.label;
  }

  /** The package's id once it is loaded: dependencies in another language are refused by it. */
  get languageId(): string | undefined {
    return this.#conn?.manifest.id;
  }

  get dependsOn(): readonly (Playground | string)[] {
    return this.#declared;
  }
  set dependsOn(value: readonly (Playground | string)[]) {
    this.#declared = [...value];
    this.#watchUses();
    this.#usesChanged(true);
  }

  get uses(): readonly Use[] {
    return usesOf(this.#asCell, this.#cells);
  }

  /** The cells this one builds on, in order, then this one; `error` when they cannot be joined. */
  #chain(): { cells: Cell[]; error?: PlaygroundError } {
    return chainOf(this.#asCell, this.#cells);
  }

  get #usesError(): { code: string; message: string } | undefined {
    const error = this.#chain().error;
    return error && { code: error.code, message: error.message };
  }

  /**
   * Every cell this one reaches through `dependsOn`, whether or not the chain is valid, to hear
   * of changes in each (a change in a dependency's own dependencies reaches it through them),
   * and the page's cells, to hear of an id that comes later.
   */
  #watchUses(): void {
    for (const off of this.#offUses) off();
    this.#offUses = [];
    if (this.#disposed) return;
    const seen = new Set<Cell>([this.#asCell]);
    const queue: Cell[] = [this.#asCell];
    while (queue.length > 0) {
      const cell = queue.shift() as Cell;
      for (const dep of cell.dependsOn) {
        const found = typeof dep === "string" ? this.#cells.get(dep) : dep[CELL];
        if (!found || seen.has(found)) continue;
        seen.add(found);
        queue.push(found);
        this.#offUses.push((found as unknown as Playground).subscribe(() => this.#usesChanged()));
      }
    }
    this.#offUses.push(this.#cells.subscribe(() => this.#usesChanged()));
    this.#usesKey = this.#currentUsesKey();
  }

  #currentUsesKey(): string {
    const doc = this.#document();
    return JSON.stringify([
      doc.text.slice(0, doc.usesEnd),
      this.uses,
      this.#usesError,
      this.#trust(),
    ]);
  }

  /**
   * Something this cell builds on changed (or `force`: its list did): when what it contributes to
   * the document differs, this cell's outputs are stale, its live outputs follow, and an editor
   * takes the new text in place (a moment after the last change: it holds the dependencies' text).
   * Nothing runs by itself.
   */
  #usesChanged(force = false): void {
    if (this.#disposed) return;
    const key = this.#currentUsesKey();
    if (key === this.#usesKey && !force) return;
    this.#usesKey = key;
    // A new dependency, or one that went, changes what is reachable.
    this.#watchUses();
    clearTimeout(this.#usesTimer);
    this.#usesTimer = undefined;
    if (this.#editor)
      this.#usesTimer = setTimeout(() => {
        this.#usesTimer = undefined;
        this.#editor?.setPrefix(this.#prefix() ?? {});
        this.#refresh();
      }, USES_QUIET_MS);
    // A dependency that turned foreign (or stopped being) moves the cell to the engine it calls for.
    this.#placeEngine();
    this.#scheduleLive();
    void this.#syncHeadless().catch(() => {});
    this.#refresh();
  }

  #document(): {
    text: string;
    firstLine: number;
    codeStart: number;
    usesEnd: number;
    usesLines: number;
    hash: string;
  } {
    const parts = this.#chain().cells.map((c) => ({
      setup: c.setup,
      prelude: c.prelude,
      code: c.code,
    }));
    const composed = composeChain(parts, this.#conn?.manifest);
    return { ...composed, hash: documentHash(composed.text) };
  }

  /** The documents the editor folds before the setup. */
  /** What an editor holds before the code: the used cells' documents, the setup and the prelude (D49, D92). */
  #prefix(): Prefix | undefined {
    const uses = this.#usedDocuments();
    if (!this.#setup && !this.#prelude && uses.length === 0) return undefined;
    const terminator = this.#conn?.manifest.document?.terminator;
    return {
      ...(uses.length > 0 ? { uses } : {}),
      ...(this.#setup ? { setup: this.#setup.replace(/\n$/, "") } : {}),
      ...(this.#prelude ? { prelude: this.#prelude.replace(/\n$/, "") } : {}),
      ...(terminator ? { terminator } : {}),
    };
  }

  #usedDocuments(): string[] {
    const parts = this.#chain().cells.map((c) => ({
      setup: c.setup,
      prelude: c.prelude,
      code: c.code,
    }));
    return usedDocuments(parts, this.#conn?.manifest);
  }

  #documentChanged(silent: boolean): void {
    if (!silent) return;
    this.#touched();
    void this.#syncHeadless().catch(() => {});
  }

  applyChanges(changes: readonly TextChange[], options: { as?: "host" | "reader" } = {}): void {
    if (options.as === "reader") {
      // A server's edit or the site's call for the reader: not typing, so no admission follows it.
      this.#readerWrote();
      this.#conn?.dropCarry();
      this.#nextBy = "host";
      if (this.#editor) this.#editor.applyLocal(changes);
      else {
        const before = this.#code;
        this.#code = applyTextChanges(before, changes);
        this.#localChange([...changes], this.#code, "host");
      }
      this.#nextBy = undefined;
      return;
    }
    this.#hostOwned = true;
    // A remote change is somebody else's text in the code (D105).
    if (changes.length > 0) {
      this.#provenanceIs("foreign");
      this.#conn?.dropCarry();
    }
    if (this.#editor) this.#editor.applyRemote(changes);
    else {
      this.#code = applyTextChanges(this.#code, changes);
      this.#documentChanged(true);
    }
  }

  async insertText(text: string, options: { at?: "cursor" | "end" } = {}): Promise<boolean> {
    const editor = await this.#needEditor();
    this.#nextBy = "host";
    try {
      return editor.insert(String(text), options.at ?? "end");
    } finally {
      this.#nextBy = undefined;
    }
  }

  get selection(): CodeRange {
    const s = this.#editor?.selection() ?? { from: 0, to: 0 };
    return codeRangeOf(this.code, s.from, s.to);
  }

  /** A change the reader (or `insertText`) made: storage, the live outputs, `start`, the event. */
  #localChange(changes: TextChange[], code: string, by: "reader" | "host"): void {
    this.#fire("playground-change", { changes, code, by });
  }

  /** The editor's callback after every update that changed the code. */
  #codeChanged(code: string, remote: boolean): void {
    this.#code = code;
    const typed = this.#lastTyped && this.#nextBy !== "host";
    this.#lastTyped = false;
    const { before, after } = this.#trackText();
    if (!remote) {
      this.#edited = true;
      // The reader's own typing, pasting or fix makes the code theirs, unless it is foreign: a
      // foreign document stays foreign through edits (D115). Typing after their first press
      // carries the admission to the new text; any other edit stops it. The site's
      // `insertText()` does not make the code theirs (D105).
      if (this.#nextBy !== "host") this.#readerWrote();
      if (typed) this.#conn?.carry(before, after);
      else this.#conn?.dropCarry();
      this.#scheduleSave();
      if (this.#options.start === "edit" && this.#conn?.state.kind === "idle")
        void this.activate().catch(() => {});
      this.#scheduleLive();
    }
    this.#touched();
  }
  #edited = false;

  #scheduleLive(): void {
    const l = this.#conn;
    if (l?.state.kind !== "ready") return;
    clearTimeout(this.#changeTimer);
    this.#changeTimer = setTimeout(() => {
      const due = l.manifest.outputs.filter(
        (o) => o.triggers.includes("change") && this.#isLiveOutput(o.id),
      );
      for (const o of due) void this.#produce(o.id, "auto", "change").catch(() => {});
    }, DEBOUNCE_MS);
  }

  // ---- stored and shared code

  /** Looks up shared and stored code and takes it unless the host wrote or the reader edited; `force`: only stored, whatever happened. True if there was some. */
  async #loadStored(force = false): Promise<boolean> {
    const options = this.#options;
    try {
      await this.#ready;
    } catch {
      return false;
    }
    const l = this.#conn as Connection;
    const names = new Set([options.language, l.manifest.id, ...l.manifest.aliases]);
    const fromLink = force ? undefined : await this.#sharedProgram(names);
    let text = fromLink;
    // A share link is foreign; a stored program is the reader's own unless the backend says it is not (D105).
    let from: Provenance = "foreign";
    if (text === undefined && this.#storage && options.storageKey) {
      const found = await this.#storage.load(options.storageKey).catch(() => undefined);
      text = found && names.has(found.language) ? found.files[0]?.text : undefined;
      // A built-in backend keeps this reader's own edits; an entry from the site's own adapter is
      // foreign unless the adapter says it is the reader's (D115).
      const own = typeof options.storage === "string" || found?.provenance === "reader";
      from = found?.provenance !== "foreign" && own ? "reader" : "foreign";
    }
    if (text === undefined || this.#disposed) return false;
    if (!force && (this.#hostOwned || this.#edited)) return true;
    this.#provenanceIs(from);
    this.#conn?.dropCarry();
    this.#code = text;
    if (this.#editor) this.#editor.applyRemote(diffText(this.#editor.text(), text));
    this.#touched();
    return true;
  }

  async openKey(key: string, fallback: string): Promise<void> {
    await this.flush();
    this.#options.storageKey = key;
    this.#edited = false;
    if (await this.#loadStored(true)) return;
    // Nothing is kept under this key yet: it starts as `fallback`, which only a reader's edit saves.
    this.#provenanceIs("page");
    if (this.#editor) this.#editor.applyRemote(diffText(this.#editor.text(), fallback));
    else this.#code = fallback;
    this.#touched();
  }

  async #sharedProgram(names: ReadonlySet<string>): Promise<string | undefined> {
    const share = this.#options.share;
    if (!share || typeof location === "undefined") return undefined;
    const prefix = `pg.${share}=`;
    const part = location.hash
      .slice(1)
      .split("&")
      .find((p) => p.startsWith(prefix));
    const program = part ? await decodeProgram(part.slice(prefix.length)) : undefined;
    return program && names.has(program.language) ? program.files[0]?.text : undefined;
  }

  #scheduleSave(): void {
    if (!this.#storage || !this.#options.storageKey) return;
    this.#pendingSave = true;
    clearTimeout(this.#saveTimer);
    this.#saveTimer = setTimeout(() => void this.flush(), SAVE_MS);
  }

  async flush(): Promise<void> {
    clearTimeout(this.#saveTimer);
    const storage = this.#storage;
    const key = this.#options.storageKey;
    if (!storage || !key || !this.#pendingSave) return;
    this.#pendingSave = false;
    const language = this.#conn?.manifest.id ?? this.#options.language;
    await storage
      .save(key, { language, files: [{ name: "main", text: this.code }] })
      .catch(() => {});
  }

  async clearStored(): Promise<void> {
    clearTimeout(this.#saveTimer);
    this.#pendingSave = false;
    const key = this.#options.storageKey;
    if (this.#storage && key) await this.#storage.delete(key).catch(() => {});
  }

  async shareLink(): Promise<string> {
    const share = this.#options.share;
    if (!share) throw new Error("shareLink() needs the share option: a name for the link");
    await this.#ready.catch(() => {});
    const program: Program = {
      language: this.#conn?.manifest.id ?? this.#options.language,
      files: [{ name: "main", text: this.code }],
    };
    const url = new URL(location.href);
    const prefix = `pg.${share}=`;
    // Only this playground's part of the fragment: the page's own and the others' stay.
    const others = url.hash
      .slice(1)
      .split("&")
      .filter((p) => p !== "" && !p.startsWith(prefix));
    url.hash = [...others, `${prefix}${await encodeProgram(program)}`].join("&");
    return url.href;
  }

  // ---- outputs

  /** Which outputs stay current (`live`). Changing it produces what became live. */
  get live(): Live {
    return this.#live;
  }
  set live(value: Live) {
    this.#live = value;
    queueMicrotask(() => this.#produceDue());
  }

  follow(output: string): () => void {
    this.#follows.set(output, (this.#follows.get(output) ?? 0) + 1);
    queueMicrotask(() => this.#produceDue());
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      const left = (this.#follows.get(output) ?? 1) - 1;
      if (left > 0) this.#follows.set(output, left);
      else this.#follows.delete(output);
    };
  }

  #isLiveOutput(id: string): boolean {
    if (this.#follows.has(id)) return true;
    const live = this.#live;
    if (live === "all") return true;
    if (live === "none" || live === "shown") return false;
    return live.includes(id);
  }

  /** Produces the live `change` and `demand` outputs that are empty or stale, once the engine is ready. */
  #produceDue(): void {
    const l = this.#conn;
    if (!l || this.#disposed || l.state.kind !== "ready") return;
    for (const o of l.manifest.outputs) {
      if (!o.triggers.includes("change") && !o.triggers.includes("demand")) continue;
      if (!this.#isLiveOutput(o.id) || this.#running.has(o.id)) continue;
      if (this.#autoTried.get(o.id) === this.#document().hash && !this.#isStaleOut(o.id)) continue;
      const out = this.#outs.get(o.id);
      const empty = !out || (out.items.length === 0 && out.status === "idle");
      if (!empty && !this.#isStaleOut(o.id)) continue;
      this.#autoTried.set(o.id, this.#document().hash);
      void this.#produce(o.id, "auto", o.triggers.includes("change") ? "change" : "demand").catch(
        () => {},
      );
    }
  }
  readonly #autoTried = new Map<string, string>();

  #staleness(out: OutState | undefined): boolean {
    if (!out) return false;
    if (out.documentHash !== undefined) return out.documentHash !== this.#document().hash;
    return out.code !== undefined && out.code !== this.code;
  }

  #isStaleOut(id: string): boolean {
    const o = this.#outs.get(id);
    if (!o || (o.items.length === 0 && o.status === "idle")) return false;
    return this.#staleness(o);
  }

  #snapshotOf(id: string): OutputSnapshot {
    const o = this.#outs.get(id);
    return {
      snapshot: 1,
      output: id,
      language: this.#conn?.manifest.id ?? this.#options.language,
      items: o ? [...o.items] : [],
      status: o?.status ?? "idle",
      ...(o?.code === undefined ? {} : { code: o.code }),
      ...(o?.firstLine === undefined ? {} : { firstLine: o.firstLine }),
      ...(o?.documentHash === undefined ? {} : { documentHash: o.documentHash }),
      ...(o?.error === undefined ? {} : { error: o.error }),
    };
  }

  output(id: string): OutputSnapshot {
    return this.#snapshotOf(id);
  }

  /** The step a running output reports, and when it began (for a status line). */
  progressOf(id: string): { step?: string; since?: number } {
    const o = this.#outs.get(id);
    return {
      ...(o?.step === undefined ? {} : { step: o.step }),
      ...(o?.startedAt === undefined ? {} : { since: o.startedAt }),
    };
  }

  isStale(snapshot: OutputSnapshot | ItemsDetail): boolean {
    if (snapshot.items.length === 0 && snapshot.status === "idle") return false;
    if (snapshot.documentHash !== undefined) return snapshot.documentHash !== this.#document().hash;
    return snapshot.code !== undefined && snapshot.code !== this.code;
  }

  isLive(snapshot: string | OutputSnapshot | ItemsDetail): boolean {
    if (typeof snapshot === "string") {
      const o = this.#outs.get(snapshot);
      return !!o?.run && !o.seeded && !this.#staleness(o);
    }
    if (!("run" in snapshot) || !snapshot.run) return false;
    const o = this.#outs.get(snapshot.output);
    return !!o && !o.seeded && o.run?.id === snapshot.run.id && !this.#staleness(o);
  }

  #emit(id: string, final: boolean): void {
    const o = this.#outs.get(id);
    if (!o?.run) return;
    this.#fire("playground-items", {
      ...this.#snapshotOf(id),
      run: o.run,
      final,
    } satisfies ItemsDetail);
  }

  /** Shows items for an output: `replace` them, or apply them as ops. */
  #show(id: string, next: Item[], replace: boolean): void {
    const o = this.#outs.get(id) as OutState;
    const before = o.items;
    const after = replace ? next : applyItems(before, next);
    this.#conn?.release(releasedRefs(o.seeded ? [] : before, after));
    o.items = after;
  }

  seed(given: OutputSnapshot | readonly OutputSnapshot[]): void {
    const list = Array.isArray(given) ? given : [given];
    void this.#ready.then(
      () => {
        const manifest = (this.#conn as Connection).manifest;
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
          if (this.#running.has(id)) continue;
          this.#outs.set(id, {
            items: snapshot.items.filter((i) => i.op !== "clear"),
            status: snapshot.status === "running" ? "idle" : snapshot.status,
            ...(snapshot.error ? { error: snapshot.error } : {}),
            ...(snapshot.code === undefined ? {} : { code: snapshot.code }),
            ...(snapshot.firstLine === undefined ? {} : { firstLine: snapshot.firstLine }),
            ...(snapshot.documentHash === undefined ? {} : { documentHash: snapshot.documentHash }),
            seeded: true,
          });
        }
        this.#touched();
      },
      () => {},
    );
  }

  // ---- running

  /**
   * The engine, ready: started through the connection for `role` (a run is admitted there,
   * D105), each step timed by `limit`.
   */
  async #engineReady(
    limit: number,
    signal: AbortSignal,
    role: "run" | "action" | "lsp",
    by: By | "auto",
  ): Promise<Connection> {
    await this.#ready;
    const l = await this.#placed();
    // Nothing is sent to a remote before the reader agrees, and an unknown remote is an error (D93).
    if (this.#remoteError) throw this.#remoteError;
    if (this.#remoteBlocked(l))
      throw new PlaygroundError(
        "remote-consent",
        `running ${l.manifest.name} sends the code to ${l.remote?.host ?? "the site's remote"}: the reader has to agree first, with a press on a control that names the host`,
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
        engine.start(role, this.#why(by), { roles: this.#roles() }).then(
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
   * alone, and the host's `initialize` and the document go to it (`#initialized`, `#syncHeadless`).
   */
  #wantsServer(): boolean {
    this.#serverWanted ||=
      this.#rung() === "full" &&
      (this.#activated || this.#host !== undefined || this.#editor !== undefined);
    return this.#serverWanted;
  }

  /** The workers' roles this playground needs: Run's, and the language server's when wanted. */
  #roles(): Role[] {
    return this.#wantsServer() ? ["outputs", "lsp"] : ["outputs"];
  }

  /** The `full` rung (D114): the editor has the language server, and so does a model without one. */
  #rung(): EditorRung {
    return this.#options.editor ?? "full";
  }

  /** Whether this playground has a language server: the `full` rung, and a worker that serves `lsp`. */
  #hasServer(l: Connection): boolean {
    return this.#rung() === "full" && l.manifest.workers.some((w) => w.serves.includes("lsp"));
  }

  /** The server connection for the editor, or for the headless document. */
  async #connect(l: Connection): Promise<void> {
    if (this.#hasServer(l) && this.#wantsServer()) await this.#connectSession(l);
  }

  /** The language-server session's connection (D85): one per engine, shared by its playgrounds. */
  #lspConnection(l: Connection): Promise<LspConnection> {
    const why = this.#why("auto");
    const locale = this.#options.locale;
    const started = l.shared(
      "lsp-session",
      // `Connection.lsp` starts the server's worker with the session's own `initialize` (D113).
      async () => {
        const { LspConnection } = await import("./lsp-session.ts");
        return LspConnection.start(
          (params, timeoutMs) => l.lsp(params, why, { timeoutMs }),
          locale ? { locale } : {},
        );
      },
      (connection) => void connection.then((c) => c.close()).catch(() => {}),
    );
    // The server is initialized, for what asks next (`#initialized`).
    const initialized = started.then(() => undefined);
    initialized.catch(() => {});
    l.shared("lsp-initialized", () => initialized);
    // A connection that failed to start is tried again by the next ask.
    started.catch(() => {
      l.unshare("lsp-session", started);
      l.unshare("lsp-initialized", initialized);
    });
    return started;
  }

  /** The session on the engine's connection: the document is opened there. */
  async #connectSession(l: Connection): Promise<void> {
    if (this.#session) return;
    if (!this.#sessionFor) {
      this.#serverState = "starting";
      this.#refresh();
      this.#sessionFor = this.#lspConnection(l);
    }
    const pending = this.#sessionFor;
    try {
      const connection = await pending;
      // Two callers wait on the same connection: the first to resume opens the document.
      if (pending !== this.#sessionFor || this.#disposed || this.#session) return;
      this.#closeHeadless();
      const session = connection.open(
        this.#uri,
        l.manifest.languageId ?? l.manifest.id,
        this.#document().text,
        (message) => this.#sync(l, message),
      );
      this.#session = session;
      session.applier = (edits) => this.#applyServerEdits(edits);
      session.foreignMarkup = () => (this.#conn ?? l).foreign;
      this.#offSession = session.onDiagnostics(() => this.#sessionDiagnostics());
      this.#serverState = "ready";
      void this.#attachServer();
      this.#sessionDiagnostics();
    } catch (error) {
      if (pending !== this.#sessionFor) return;
      this.#sessionFor = undefined;
      this.#serverState = "failed";
      this.#engineError ??= asError(error);
    }
    this.#refresh();
  }

  #closeSession(): void {
    this.#offSession?.();
    this.#offSession = undefined;
    this.#session?.detach();
    this.#session = undefined;
    this.#sessionFor = undefined;
  }

  /** The session's diagnostics are the model's when no editor shows them (an editor reports its own, placed over typing). */
  #sessionDiagnostics(): void {
    const session = this.#session;
    if (!session || this.#editor) return;
    const { items, version } = session.diagnostics;
    if (version !== undefined && version < session.version) return;
    const layout = this.#layout;
    this.#diagnostics = items.map((d) => ({ ...d, range: toCode(d.range, layout) }));
    this.#fire("playground-diagnostics", { diagnostics: [...this.#diagnostics] });
    this.#touched();
  }

  /** A server's `workspace/applyEdit` for this document: the reader's edit, if it lies in the code. */
  #applyServerEdits(edits: readonly { range: Range; newText: string }[]): boolean {
    const session = this.#session;
    const doc = this.#document();
    if (!session || session.text !== doc.text) return false;
    const changes = codeChanges(doc.text, doc.codeStart, edits);
    if (!changes) return false;
    this.applyChanges(changes, { as: "reader" });
    return true;
  }

  get #uri(): string {
    return this.#conn?.uri ?? `playground:///${this.#id}/main`;
  }

  /** Plugs the editor into the session: the `full` rung's chunk, loaded now. */
  async #attachServer(): Promise<void> {
    const editor = this.#editor;
    const session = this.#session;
    if (!editor || !session || this.#rung() !== "full") return;
    const { sessionExtensions } = await import("./editor-lsp.ts");
    if (this.#editor !== editor || this.#session !== session || this.#rung() !== "full") return;
    editor.setServer((start, disable) => sessionExtensions(session, start, disable));
  }

  /**
   * The server initialized for what runs without a session (below the `full` rung, or a
   * package with no `lsp` worker): the host's `initialize` and nothing more, once per engine.
   * The worker reads the document it runs from what the page told it.
   */
  #initialized(l: Connection): Promise<void> {
    const why = this.#why("auto");
    const locale = this.#options.locale;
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
          { roles: this.#roles() },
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
  async #syncHeadless(): Promise<void> {
    if (this.#session) {
      this.#session.update(this.#document().text);
      this.#session.flush();
      return;
    }
    const l = this.#conn;
    if (!l) return;
    if (l.state.kind !== "ready") return;
    await this.#initialized(l);
    const text = this.#document().text;
    if (!this.#headless) {
      this.#headless = { version: 1, text };
      this.#sync(l, {
        method: "textDocument/didOpen",
        params: {
          textDocument: {
            uri: this.#uri,
            languageId: l.manifest.languageId ?? l.manifest.id,
            version: 1,
            text,
          },
        },
      });
    } else if (this.#headless.text !== text) {
      this.#headless.version++;
      this.#headless.text = text;
      this.#sync(l, {
        method: "textDocument/didChange",
        params: {
          textDocument: { uri: this.#uri, version: this.#headless.version },
          contentChanges: [{ text }],
        },
      });
    }
  }

  /**
   * Tells the worker about this document's text. Text the reader has not admitted (a foreign
   * change after their press) is not sent: the kernel refuses it, and the worker keeps the text it has (D115).
   */
  #sync(l: Connection, message: DocumentSync): void {
    try {
      l.sync(message, this.#why("auto"));
    } catch (error) {
      if (!(error instanceof PlaygroundError && error.code === "foreign-code")) throw error;
    }
  }

  #closeHeadless(): void {
    const l = this.#conn;
    if (!this.#headless || !l) return;
    this.#headless = undefined;
    this.#sync(l, {
      method: "textDocument/didClose",
      params: { textDocument: { uri: this.#uri } },
    });
  }

  /** Why the model asks its connection (D105): who asks, about the document as it is when the kernel looks. */
  #why(by: By | "auto"): Why {
    const model = this;
    return {
      // An output that follows the code is the site's own call: it runs what the reader admitted.
      by: by === "auto" ? "host" : by,
      get document(): WhyDocument {
        return model.#whyDocument();
      },
    };
  }

  #whyDocument(): WhyDocument {
    const chain = this.#chain();
    const parts = chain.cells.map((c) => ({ setup: c.setup, prelude: c.prelude, code: c.code }));
    return {
      // The composed document's most foreign part decides: a cell that builds on foreign code runs that code too (D92, D115).
      provenance: this.#trust(),
      since: this.#sinceNow(),
      text: composeChain(parts, this.#conn?.manifest).text,
    };
  }

  async activate(options: { by?: By } = {}): Promise<void> {
    this.#activated = true;
    const controller = new AbortController();
    const l = await this.#engineReady(
      START_STEP_MS,
      controller.signal,
      "lsp",
      options.by ?? "host",
    ).catch((e) => {
      throw asError(e);
    });
    await this.#needEditor().catch(() => undefined);
    await this.#connect(l);
    if (this.#sessionFor) await this.#sessionFor.catch(() => {});
  }

  run(outputs?: string | readonly string[], options: RunOptions = {}): Run {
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
    const serial = ++this.#serial;
    const own = new AbortController();
    const signal = options.signal ? AbortSignal.any([options.signal, own.signal]) : own.signal;
    const result = this.#runMany(run, outputs, { ...options, signal }, serial);
    return runHandle(this, run.id, result, () =>
      own.abort(new DOMException("cancelled", "AbortError")),
    );
  }

  async #runMany(
    run: RunInfo,
    wanted: string | readonly string[] | undefined,
    options: RunOptions,
    serial: number,
  ): Promise<RunResult> {
    await this.#ready.catch((e) => {
      throw asError(e);
    });
    // The code to run is what a link or the store put in the editor, if either did (D105).
    await this.#loaded;
    const conn = this.#placing ? await this.#placed() : (this.#conn as Connection);
    // Foreign code waits for the reader's own Run (D105): the kernel refuses, before anything starts.
    const by = options.by ?? "host";
    conn.admit(this.#why(by));
    run.by = conn.reader(by) ? "reader" : "host";
    // The reader's agreement to send the code to the site's remote (D93, D115): only a press through
    // an element that names its host carries it. A press without it is held back, and the view asks.
    if (this.#remoteBlocked(conn)) {
      if (run.by === "reader" && conn.allowRemote(by)) this.#refresh();
      else if (run.by === "reader") {
        this.#remoteAsks++;
        this.#refresh();
        return { run, outputs: {} };
      }
    }
    const manifest = (this.#conn as Connection).manifest;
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
      await this.activate();
      return result;
    }
    const first = manifest.outputs.find((o) => o.id === ids[0]);
    run.trigger = first ? this.#ownTrigger(first) : "run";
    const ceiling = new AbortController();
    const timer =
      this.#options.runTimeout === undefined
        ? undefined
        : setTimeout(
            () =>
              ceiling.abort(
                new PlaygroundError(
                  "timeout",
                  `the run took longer than ${this.#options.runTimeout} ms`,
                  { step: "the whole run", ms: this.#options.runTimeout as number },
                ),
              ),
            this.#options.runTimeout,
          );
    try {
      for (const id of ids) {
        if ((serial !== this.#serial && wanted === undefined) || options.signal?.aborted) {
          result.outputs[id] = { ...this.#snapshotOf(id), status: "cancelled" };
          continue;
        }
        result.outputs[id] = await this.#produce(id, by, undefined, { options, run, ceiling });
      }
    } finally {
      clearTimeout(timer);
    }
    return result;
  }

  #ownTrigger(o: OutputDecl): "run" | "change" | "demand" {
    return o.triggers.includes("run") ? "run" : o.triggers.includes("demand") ? "demand" : "change";
  }

  /**
   * Produces one output and settles with its snapshot, after the final event.
   * An older run of the same output is cancelled and resolves `cancelled`.
   */
  async #produce(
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
    await this.#ready.catch((e) => {
      throw asError(e);
    });
    const l = this.#conn as Connection;
    const decl = l.manifest.outputs.find((o) => o.id === id) as OutputDecl;
    // An output that follows the code never starts a remote by itself (D93): it waits for the reader's Run.
    if (by === "auto" && this.#remoteBlocked(l)) return this.#snapshotOf(id);
    const kind = trigger ?? this.#ownTrigger(decl);
    // The cells it builds on must join into one document (D92).
    const joined = this.#chain().error;
    if (joined) throw joined;
    const info: RunInfo = extra.run ?? {
      id: `run-${++nextRun}`,
      by: by === "auto" ? "auto" : l.reader(by) ? "reader" : "host",
      trigger: kind,
      ...(extra.action ? { action: { id: extra.action.id, item: extra.action.item } } : {}),
    };
    if (extra.action && !info.action)
      info.action = { id: extra.action.id, item: extra.action.item };
    const options = extra.options ?? {};
    this.#controllers.get(id)?.abort(new DOMException("superseded", "AbortError"));
    const controller = new AbortController();
    this.#controllers.set(id, controller);
    const external = [options.signal, extra.ceiling?.signal].filter(
      (s): s is AbortSignal => s !== undefined,
    );
    const forward = (s: AbortSignal) => () => controller.abort(s.reason);
    for (const s of external) {
      if (s.aborted) controller.abort(s.reason);
      else s.addEventListener("abort", forward(s), { once: true });
    }
    const fresh = !extra.action;
    const doc = this.#document();
    const state: OutState = this.#outs.get(id) ?? { items: [], status: "idle", seeded: false };
    this.#outs.set(id, state);
    state.run = info;
    state.status = "running";
    delete state.error;
    delete state.step;
    state.startedAt = Date.now();
    state.code = this.code;
    state.firstLine = doc.firstLine;
    state.documentHash = doc.hash;
    if (fresh && kind !== "change") {
      this.#show(id, [], true);
      state.seeded = false;
    }
    this.#running.add(id);
    this.#touched();
    this.#emit(id, false);

    const finish = (status: OutputStatus, error?: unknown): OutputSnapshot => {
      if (this.#controllers.get(id) === controller) this.#controllers.delete(id);
      this.#running.delete(id);
      state.status = status;
      delete state.step;
      if (error !== undefined) state.error = errorOf(error);
      this.#touched();
      this.#emit(id, true);
      return this.#snapshotOf(id);
    };
    const limit = options.timeout ?? undefined;
    try {
      const conn = await this.#engineReady(
        limit ?? START_STEP_MS,
        controller.signal,
        extra.action ? "action" : "run",
        by,
      );
      if (controller.signal.aborted)
        throw controller.signal.reason ?? new DOMException("", "AbortError");
      // A dependency changed a moment ago: the editor holds its text, and the server reads the
      // document from the editor, so the editor takes the new text in place before this run starts (D92).
      if (this.#usesTimer !== undefined) {
        clearTimeout(this.#usesTimer);
        this.#usesTimer = undefined;
        this.#editor?.setPrefix(this.#prefix() ?? {});
      }
      await this.#editorMaking?.catch(() => {});
      await this.#connect(conn);
      await this.#syncHeadless();
      if (controller.signal.aborted)
        throw controller.signal.reason ?? new DOMException("", "AbortError");
      const limits: RunLimits = {
        ...(limit === undefined ? {} : { timeoutMs: limit }),
        onStep: (step) => {
          state.step = step;
          this.#touched();
        },
      };
      const stream = (streamed: Item[]) => {
        if (this.#controllers.get(id) !== controller) return;
        this.#show(id, streamed, false);
        this.#touched();
        this.#emit(id, false);
      };
      const selection = this.#editor?.selection();
      const firstLine = doc.firstLine;
      const range = decl.needs ? this.#needsRange(options.range, selection, decl) : undefined;
      // The kernel admits the produce (D105) and makes a worker's timeout the error `timeout`.
      const why = this.#why(by);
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
              ...(this.#tests
                ? { context: [{ name: "tests", text: this.#tests, role: "tests" as const }] }
                : {}),
              ...(options.args === undefined ? {} : { args: options.args }),
              ...(firstLine > 0 ? { firstLine } : {}),
              ...inputsOf(decl, options),
            },
            why,
            stream,
            controller.signal,
            limits,
          );
      if (controller.signal.aborted)
        throw controller.signal.reason ?? new DOMException("", "AbortError");
      this.#show(id, result.items ?? [], kind === "change" && !extra.action);
      return finish(result.status);
    } catch (error) {
      if (this.#controllers.get(id) !== controller) {
        // A later run took its place: it owns the output now.
        return { ...this.#snapshotOf(id), status: "cancelled" };
      }
      if (controller.signal.aborted && controller.signal.reason instanceof PlaygroundError)
        return finish("timeout", controller.signal.reason);
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === "AbortError")
      )
        return finish("cancelled");
      if (error instanceof PlaygroundError && error.code === "timeout")
        return finish("timeout", error);
      return finish("failed", error);
    } finally {
      for (const s of external) s.removeEventListener("abort", forward(s));
    }
  }

  /** The range an output that `needs` one gets: the host's, else the editor's selection. */
  #needsRange(
    given: RangeInput | undefined,
    selection: { from: number; to: number } | undefined,
    decl: OutputDecl,
  ): Range | undefined {
    const layout = this.#layout;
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

  act(
    output: string,
    item: string,
    action: string,
    args?: unknown,
    options: { by?: By } = {},
  ): Promise<RunResult> {
    const by = options.by ?? "host";
    const o = this.#outs.get(output);
    if (!o || o.seeded || !o.run || this.#staleness(o))
      return Promise.reject(
        new PlaygroundError(
          "cancelled",
          `the output "${output}" is not live: its buttons belong to another run or to older code`,
          { output },
        ),
      );
    const run: RunInfo = {
      id: `run-${++nextRun}`,
      by: this.#conn?.reader(by) ? "reader" : "host",
      trigger: "demand",
      action: { id: action, item },
    };
    return this.#produce(output, by, "demand", {
      run,
      action: { id: action, item, ...(args === undefined ? {} : { args }) },
    }).then((snapshot) => ({ run, outputs: { [output]: snapshot } }));
  }

  cancel(output?: string): void {
    for (const [id, controller] of [...this.#controllers])
      if (output === undefined || id === output)
        controller.abort(new DOMException("cancelled", "AbortError"));
  }

  stop(): void {
    this.cancel();
    // The engine stops unless another playground holds it.
    this.#conn?.stop();
  }

  async reset(): Promise<void> {
    const l = this.#conn;
    this.cancel();
    if (l && l.state.kind === "ready") await l.reset().catch(() => {});
    this.#outs.clear();
    this.#autoTried.clear();
    if (this.#editor) this.#editor.setText(this.#original);
    else {
      this.#code = this.#original;
      this.#documentChanged(true);
    }
    // After the editor's own change event, which counts as the reader's.
    this.#provenanceIs("page");
    await this.clearStored();
    this.#touched();
  }

  // ---- queries

  get diagnostics(): readonly Diagnostic[] {
    return this.#diagnostics;
  }

  get marked(): readonly CodeRange[] {
    return this.#marked;
  }

  get linked(): readonly CodeRange[] {
    return this.#linked;
  }

  get hovered(): CodeRange | undefined {
    return this.#hovered;
  }

  get firstLine(): number {
    return firstLineOf(this.#layout);
  }

  toCodeRange(range: Range, options: { firstLine?: number } = {}): CodeRange {
    return toCode(range, this.#layout, options.firstLine);
  }

  #toDocRange(input: RangeInput): Range {
    return toDocumentRange(resolveRange(input, this.#layout), this.#layout);
  }

  async hover(
    at: number | Position,
    options: { part?: "setup" | "prelude" } = {},
  ): Promise<Hover | null> {
    if (this.#session) {
      const position = this.#atPosition(at, options.part);
      const layout = this.#layout;
      const answer = await this.#ask(null, (s) => s.hover(position));
      if (!answer) return null;
      const { text, html } = await render(answer.contents, this.#conn?.foreign ?? false);
      if (text === "") return null;
      return { text, html, ...(answer.range ? { range: toCode(answer.range, layout) } : {}) };
    }
    return null;
  }

  async inlayHints(range?: RangeInput): Promise<InlayHint[]> {
    if (this.#session) {
      const doc = range ? this.#toDocRange(range) : undefined;
      const first = firstLineOf(this.#layout);
      const answer = await this.#ask(undefined, (s) => s.inlayHints(doc));
      return (answer?.hints ?? [])
        .filter((h) => h.position.line >= first)
        .map((h) => ({
          ...h,
          position: { line: h.position.line - first, character: h.position.character },
        }));
    }
    return [];
  }

  get capabilities(): Capabilities {
    if (this.#state.server !== "ready") return NO_CAPABILITIES;
    return this.#session ? this.#session.capabilities : NO_CAPABILITIES;
  }

  /** The session, with the server's answer to a query ready for it: none unless the model uses one and the server is up. */
  #ask<T>(fallback: T, query: (session: LspSession) => Promise<T>): Promise<T> {
    const session = this.#session;
    if (!session || this.#state.server !== "ready" || session.closed)
      return Promise.resolve(fallback);
    session.update(this.#document().text);
    return query(session).catch(() => fallback);
  }

  /** A place in the code (offset or position) as a position in the document. */
  #atPosition(at: number | Position, part?: "setup" | "prelude"): Position {
    const layout = this.#layout;
    const range = resolveRange(
      typeof at === "number"
        ? { from: at, to: at, ...(part ? { part } : {}) }
        : { start: at, end: at, ...(part ? { part } : {}) },
      layout,
    );
    return toDocumentRange(range, layout).start;
  }

  async diagnosticsSettled(): Promise<readonly Diagnostic[]> {
    const session = this.#session;
    if (!session || this.#state.server !== "ready") return this.#diagnostics;
    session.update(this.#document().text);
    await session.diagnosticsSettled().catch(() => undefined);
    // An editor places the diagnostics itself; give it the turn it needs.
    await Promise.resolve();
    if (!this.#editor) this.#sessionDiagnostics();
    return this.#diagnostics;
  }

  async complete(at: number | Position): Promise<CompletionItem[]> {
    const position = this.#atPosition(at);
    const layout = this.#layout;
    const answer = await this.#ask(undefined, (s) => s.completion(position));
    return (answer?.items ?? []).map((i) => ({
      label: i.label,
      ...(i.kind === undefined ? {} : { kind: i.kind }),
      ...(i.detail ? { detail: i.detail } : {}),
      ...(i.documentation ? { documentation: i.documentation.value } : {}),
      insertText: i.insertText,
      ...(i.filterText ? { filterText: i.filterText } : {}),
      ...(i.sortText ? { sortText: i.sortText } : {}),
      ...(i.range ? { range: toCode(i.range, layout) } : {}),
    }));
  }

  async signatureHelp(at: number | Position): Promise<SignatureHelp | null> {
    const position = this.#atPosition(at);
    const answer = await this.#ask(null, (s) => s.signatureHelp(position));
    if (!answer) return null;
    return {
      signatures: answer.signatures.map((sig) => ({
        label: sig.label,
        ...(sig.documentation ? { documentation: sig.documentation.value } : {}),
        parameters: sig.parameters.map((p) => ({
          label: Array.isArray(p.label) ? sig.label.slice(p.label[0], p.label[1]) : p.label,
          ...(p.documentation ? { documentation: p.documentation.value } : {}),
        })),
        ...(sig.activeParameter === undefined ? {} : { activeParameter: sig.activeParameter }),
      })),
      activeSignature: answer.activeSignature,
      activeParameter: answer.activeParameter,
    };
  }

  #locations(found: readonly { uri: string; range: Range }[]): CodeLocation[] {
    const layout = this.#layout;
    const own = this.#uri;
    return found.map((l) =>
      l.uri === own
        ? { own: true, uri: l.uri, range: toCode(l.range, layout) }
        : { own: false, uri: l.uri, range: l.range },
    );
  }

  async definition(at: number | Position): Promise<CodeLocation[]> {
    const position = this.#atPosition(at);
    return this.#locations(await this.#ask([], (s) => s.definition(position)));
  }

  async references(
    at: number | Position,
    options: { includeDeclaration?: boolean } = {},
  ): Promise<CodeLocation[]> {
    const position = this.#atPosition(at);
    return this.#locations(
      await this.#ask([], (s) => s.references(position, options.includeDeclaration ?? true)),
    );
  }

  async highlights(at: number | Position): Promise<DocumentHighlight[]> {
    const position = this.#atPosition(at);
    const layout = this.#layout;
    const found = await this.#ask([], (s) => s.highlights(position));
    return found.map((h) => ({ range: toCode(h.range, layout), kind: h.kind }));
  }

  async foldingRanges(): Promise<FoldingRange[]> {
    const first = firstLineOf(this.#layout);
    const found = await this.#ask([], (s) => s.foldingRanges());
    return found
      .filter((f) => f.startLine >= first)
      .map((f) => ({ ...f, startLine: f.startLine - first, endLine: f.endLine - first }));
  }

  /** Server edits as changes in the reader's code, for the document as it stands; null if they reach hidden code. */
  #changesOf(
    session: LspSession,
    edits: readonly { range: Range; newText: string }[],
  ): TextChange[] | null {
    const doc = this.#document();
    if (session.text !== doc.text) return null;
    return codeChanges(doc.text, doc.codeStart, edits);
  }

  async codeActions(
    range: RangeInput,
    options: { only?: readonly string[] } = {},
  ): Promise<CodeAction[]> {
    const layout = this.#layout;
    const resolved = toDocumentRange(resolveRange(range, layout), layout);
    const code = this.code;
    return this.#ask([], async (session) => {
      const actions = await session.codeActions(resolved, options);
      if (!session.isCurrent(session.version)) return [];
      return actions.flatMap((a) => {
        const edits = a.edit ? session.editsFor(a.edit) : null;
        const changes = edits ? this.#changesOf(session, edits) : null;
        // One that only runs a command, or edits elsewhere or in hidden code, is not offered.
        return changes
          ? [
              {
                title: a.title,
                ...(a.kind ? { kind: a.kind } : {}),
                ...(a.isPreferred ? { isPreferred: true } : {}),
                changes,
                code,
              },
            ]
          : [];
      });
    });
  }

  async applyCodeAction(action: CodeAction): Promise<boolean> {
    if (action.code !== this.code || this.#readOnly()) return false;
    try {
      this.applyChanges(action.changes, { as: "reader" });
    } catch {
      return false;
    }
    return true;
  }

  /** Read-only, or with no editor to type in (the `none` rung implies it, D114). */
  #readOnly(): boolean {
    return (this.#options.readOnly ?? false) || this.#options.editor === "none";
  }

  async format(options: { range?: RangeInput } = {}): Promise<boolean> {
    if (this.#readOnly()) return false;
    const layout = this.#layout;
    const range = options.range
      ? toDocumentRange(resolveRange(options.range, layout), layout)
      : undefined;
    return this.#ask(false, async (session) => {
      const answer = await session.format(range);
      if (!answer || !session.isCurrent(answer.version)) return false;
      const changes = this.#changesOf(session, answer.edits);
      if (!changes) return false;
      if (changes.length > 0) this.applyChanges(changes, { as: "reader" });
      return true;
    });
  }

  async rename(at: number | Position, newName: string): Promise<number> {
    if (this.#readOnly()) return 0;
    const position = this.#atPosition(at);
    return this.#ask(0, async (session) => {
      const answer = await session.rename(position, newName);
      if (!answer || !session.isCurrent(answer.version)) return 0;
      const edits = session.editsFor(answer.edit);
      const changes = edits ? this.#changesOf(session, edits) : null;
      if (!changes) return 0;
      if (changes.length > 0) this.applyChanges(changes, { as: "reader" });
      return changes.length;
    });
  }

  /**
   * The grammar's tokens of the code: empty until the highlighter's chunk has loaded (the first
   * call starts it, and the listeners hear when it is there; D112).
   */
  tokens(): Token[] {
    const l = this.#conn?.package;
    if (!l) return [];
    if (!this.#highlighter || this.#highlightingFor !== l.grammarSource) {
      void this.#loadHighlight(l).then(
        () => this.#touched(),
        () => {},
      );
      return [];
    }
    return this.#highlighter
      .tokenize(l.grammar, this.code)
      .filter((t) => t.classes !== "" && t.to > t.from);
  }

  mark(ranges: readonly RangeInput[] | null, options: { scroll?: boolean } = {}): void {
    const layout = this.#layout;
    this.#marked = (ranges ?? []).map((r) => resolveRange(r, layout));
    this.#editor?.mark(
      this.#marked.map((r) => toDocumentRange(r, layout)),
      options.scroll ?? false,
    );
    this.#fire("playground-link", {
      ranges: this.#marked.length > 0 ? [...this.#marked] : null,
      origin: "mark",
    });
    this.#touched();
  }

  link(ranges: readonly RangeInput[] | null, options: { scroll?: boolean } = {}): void {
    const layout = this.#layout;
    this.#linked = (ranges ?? []).map((r) => resolveRange(r, layout));
    this.#editor?.link(
      this.#linked.map((r) => toDocumentRange(r, layout)),
      options.scroll ?? false,
    );
    this.#fire("playground-link", {
      ranges: this.#linked.length > 0 ? [...this.#linked] : null,
      origin: "hover",
    });
    this.#touched();
  }

  examples(): Promise<{ name: string; code: string }[]> {
    this.#examples ??= this.#ready.then(async () => {
      const l = (this.#conn as Connection).package;
      return Promise.all(
        l.manifest.examples.map(async (e) => {
          const url = new URL(e.path, l.base);
          const response = await fetch(url);
          if (!response.ok)
            throw new PlaygroundError("network", `${e.path}: HTTP ${response.status}`, {
              url: url.href,
            });
          return { name: e.name, code: await response.text() };
        }),
      );
    });
    this.#examples.catch(() => {
      this.#examples = undefined;
    });
    return this.#examples;
  }

  // ---- the editor

  attach(
    host: HTMLElement,
    options: { defer?: boolean; editor?: EditorFactory } = {},
  ): Promise<void> {
    if (options.editor) this.#adapter = options.editor;
    if (this.#host !== host) {
      if (this.#editor) this.detach();
      this.#host = host;
    }
    if (options.defer || this.#rung() === "none") return Promise.resolve();
    const mode = this.load;
    if (mode === "eager" || this.#editor) return this.#needEditor().then(() => undefined);
    this.#whenWanted(host, mode);
    this.#refresh();
    return Promise.resolve();
  }

  #stopWaiting: (() => void) | undefined;

  /** Makes the editor when `mode` says so; at once where the browser cannot tell. */
  #whenWanted(host: HTMLElement, mode: Exclude<LoadMode, "eager">): void {
    this.#stopWaiting?.();
    const make = () => {
      this.#stopWaiting?.();
      if (this.#host === host) void this.#needEditor().catch(() => {});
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
      this.#stopWaiting = () => seen.disconnect();
    } else if (mode === "idle") {
      if (g.requestIdleCallback) {
        const id = g.requestIdleCallback(make);
        this.#stopWaiting = () => g.cancelIdleCallback?.(id);
      } else {
        const id = setTimeout(make, 1);
        this.#stopWaiting = () => clearTimeout(id);
      }
    } else if (mode === "click") {
      const events = ["pointerdown", "focusin"] as const;
      for (const type of events) host.addEventListener(type, make, { once: true });
      this.#stopWaiting = () => {
        for (const type of events) host.removeEventListener(type, make);
      };
    } else make();
  }

  /** The editor's rung changed (D114): make, raise, lower or drop the editor, keeping the text. */
  #rungChanged(): void {
    const rung = this.#rung();
    if (rung === "none") {
      this.#stopWaiting?.();
      this.#stopWaiting = undefined;
      this.#dropEditor();
    } else if (!this.#editor && this.#host) void this.#needEditor().catch(() => {});
    if (rung === "full") {
      const conn = this.#conn;
      if (this.#session) void this.#attachServer();
      else if (conn?.state.kind === "ready") void this.#connect(conn);
    } else {
      this.#editor?.setServer(null);
      this.#dropServer();
    }
    this.#refresh();
  }

  /** Below the `full` rung nothing keeps a session, and the diagnostics it gave are gone. */
  #dropServer(): void {
    // The server is told the document is closed; the next run opens it as the page's own.
    this.#session?.close();
    this.#closeSession();
    this.#serverState = "off";
    if (this.#diagnostics.length > 0) {
      this.#diagnostics = [];
      this.#fire("playground-diagnostics", { diagnostics: [] });
    }
  }

  /** The editor goes, its text stays: the page's own code shows again (`editor="none"`). */
  #dropEditor(): void {
    const editor = this.#editor;
    if (!editor) return;
    this.#offDiagnostics?.();
    this.#offDiagnostics = undefined;
    this.#code = editor.text();
    this.#editor = undefined;
    this.#editorMaking = undefined;
    editor.destroy();
  }

  detach(): void {
    this.#stopWaiting?.();
    this.#stopWaiting = undefined;
    this.#offDiagnostics?.();
    this.#offDiagnostics = undefined;
    const editor = this.#editor;
    if (editor) this.#code = editor.text();
    this.#editor = undefined;
    this.#editorMaking = undefined;
    editor?.destroy();
    this.#host = undefined;
    if (this.#session || this.#headless) void this.#syncHeadless().catch(() => {});
    this.#sessionDiagnostics();
    this.#refresh();
  }

  async #needEditor(): Promise<EditorAdapter> {
    if (this.#editor) return this.#editor;
    const host = this.#host;
    if (this.#rung() === "none")
      throw new PlaygroundError("cancelled", 'no editor: this playground has editor="none"');
    if (!host)
      throw new PlaygroundError("cancelled", "no editor: nothing was attached to show one");
    this.#editorMaking ??= this.#makeEditor(host);
    await this.#editorMaking;
    if (!this.#editor) throw new PlaygroundError("cancelled", "the editor was detached");
    return this.#editor;
  }

  /** The package's highlighter: the chunk, then the grammar, which nothing fetched before this. */
  #loadHighlight(l: Connection["package"]): Promise<Highlighter> {
    if (!this.#highlighting || this.#highlightingFor !== l.grammarSource) {
      this.#highlightingFor = l.grammarSource;
      this.#highlighter = undefined;
      const making = import("./highlight.ts")
        .then((m) => m.highlighterOf(l))
        .then((highlighter) => {
          if (this.#highlightingFor === l.grammarSource) this.#highlighter = highlighter;
          return highlighter;
        });
      this.#highlighting = making;
      // A failure is tried again at the next call, not remembered.
      making.catch(() => {
        if (this.#highlighting === making) this.#highlighting = undefined;
      });
    }
    return this.#highlighting;
  }

  async #makeEditor(host: HTMLElement): Promise<void> {
    const gone = () => this.#disposed || this.#host !== host || this.#rung() === "none";
    // The highlighter's chunk comes with the editor's; the grammar is fetched once the package is known.
    const [createEditor] = await Promise.all([
      this.#adapter ?? import("./editor.ts").then((m) => m.createEditor),
      import("./highlight.ts"),
      this.#ready,
      this.#loaded,
    ]).catch((e) => {
      this.#editorMaking = undefined;
      throw asError(e);
    });
    if (gone()) {
      this.#editorMaking = undefined;
      return;
    }
    const highlighter = await this.#loadHighlight((this.#conn as Connection).package).catch((e) => {
      this.#editorMaking = undefined;
      throw asError(e);
    });
    if (gone()) {
      this.#editorMaking = undefined;
      return;
    }
    const conn = this.#conn as Connection;
    const l = conn.package;
    const options = this.#options;
    const code = this.#code;
    const prefix = this.#prefix();
    const editor = createEditor({
      host,
      doc: code,
      ...(prefix ? { prefix } : {}),
      // A cell that builds on others gets a toggle line later: keep its place (D106).
      reserve: this.#declared.length > 0,
      highlighter,
      language: l.grammar,
      readOnly: this.#readOnly(),
      ...(options.keymap ? { keymap: options.keymap } : {}),
      label: options.label ?? `${l.manifest.name} code`,
      ...(l.manifest.editor?.indentUnit ? { indent: l.manifest.editor.indentUnit } : {}),
      ...(l.manifest.editor?.wordChars ? { wordChars: l.manifest.editor.wordChars } : {}),
      ...(options.disable ? { disable: options.disable } : {}),
      unavailable: () =>
        this.#state.server === "none"
          ? "This language has no language server."
          : this.#state.server === "starting"
            ? "The language server is starting."
            : "Nothing yet: the language server is not started.",
      onRun: (event) => void this.run(undefined, { by: event ?? "host" }).catch(() => {}),
      onHover: (position) => {
        this.#hovered = position
          ? toCode({ start: position, end: position }, this.#layout)
          : undefined;
        this.#touched();
      },
      ...(options.start === "focus"
        ? {
            onFocus: () => {
              if (this.#conn?.state.kind === "idle") void this.activate().catch(() => {});
            },
          }
        : {}),
      onLocalChange: (changes, text, typed) => {
        this.#lastTyped = typed;
        this.#localChange(changes, text, this.#nextBy ?? "reader");
      },
      onChange: (text, remote) => this.#codeChanged(text, remote),
    });
    if (this.#disposed || this.#host !== host) {
      editor.destroy();
      return;
    }
    this.#editor = editor;
    this.#offDiagnostics = editor.onDiagnostics((diagnostics) => {
      const layout = this.#layout;
      this.#diagnostics = diagnostics.map((d) => ({ ...d, range: toCode(d.range, layout) }));
      this.#fire("playground-diagnostics", { diagnostics: [...this.#diagnostics] });
      this.#touched();
    });
    if (this.#marked.length > 0)
      editor.mark(this.#marked.map((r) => toDocumentRange(r, this.#layout)));
    if (options.keymap) void editor.setKeymap(options.keymap);
    if (this.#focusQueued) {
      editor.focus(this.#focusQueued.at);
      this.#focusQueued = undefined;
    }
    if (this.#session) void this.#attachServer();
    else if (conn.state.kind === "ready") void this.#connect(conn);
    this.#refresh();
  }

  /** Switches the key bindings of the editor (the `keymap` attribute). */
  setKeymap(keymap: Keymap): void {
    this.#options.keymap = keymap;
    void this.#editor?.setKeymap(keymap);
  }

  focus(options: FocusOptions & { at?: "start" | "end" } = {}): void {
    if (this.#editor) {
      this.#editor.focus(options.at);
      return;
    }
    this.#focusQueued = options;
    if (this.#host) void this.#needEditor().catch(() => {});
  }

  /** The editor, once made (for a host that wants CodeMirror's own view). */
  get editor(): EditorAdapter | undefined {
    return this.#editor;
  }

  dispose(): void {
    if (this.#disposed) return;
    // A pending save is not lost: it is written before the model goes.
    void this.flush();
    this.#disposed = true;
    clearTimeout(this.#changeTimer);
    clearTimeout(this.#saveTimer);
    clearTimeout(this.#usesTimer);
    this.#offCell?.();
    this.#offCell = undefined;
    for (const off of this.#offUses) off();
    this.#offUses = [];
    this.cancel();
    this.#stopWaiting?.();
    this.#pageListeners?.();
    this.#offEngine?.();
    this.#offDiagnostics?.();
    this.#editor?.destroy();
    this.#editor = undefined;
    this.#session?.close();
    this.#closeSession();
    // After the editor and the session closed their document through it.
    this.#conn?.close();
    this.#publish();
    this.#store.dispose();
  }
}

if (typeof Symbol.dispose === "symbol")
  Object.defineProperty(PlaygroundModel.prototype, Symbol.dispose, {
    value(this: PlaygroundModel) {
      this.dispose();
    },
    configurable: true,
    writable: true,
  });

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

/** Makes a playground. Nothing is fetched until it is asked for, apart from the package's manifest and grammar. */
export function createPlayground(options: PlaygroundOptions): Playground {
  return new PlaygroundModel(options);
}

export type { Manifest, Probe };
export { codeRangesOverlap, checkItem };
