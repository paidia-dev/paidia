/**
 * The facade (docs/plan.md D117, D137): `createPlayground()` gives the model core
 * (`./model/model.ts`) with the core's table of features and the site's, and every feature's
 * snapshot key from the start. A feature's methods are reached through `feature(name)`, which
 * loads it; a bundler that imports `createModel` instead holds the core and the features it names.
 */

// `Symbol.dispose` in the published types, whatever `lib` a site compiles with.
/// <reference lib="esnext.disposable" preserve="true" />
import type { PreloadStage } from "../data/preload.ts";
import type { StatesSource } from "../data/states.ts";
import { type By, type PackageIndex, siteSettings } from "../kernel/index.ts";
import { own } from "../protocol/freeze.ts";
import type { OutputDecl, Range } from "../protocol/index.ts";
import type { TextChange } from "./changes.ts";
import type { EditorAdapter, EditorFactory } from "./editor.ts";
import type { Token } from "./highlight.ts";
import { FEATURES, siteRows } from "./features/table.ts";
import type { Disposer, Feature, FeatureApis } from "./model/feature.ts";
import { FACADE, type Facade, ModelCore } from "./model/model.ts";
import type {} from "./features/lsp.ts";
import type {} from "./features/share.ts";
import type {} from "./features/examples.ts";
import type {} from "./features/marks.ts";
import type {} from "./features/diff.ts";
import type {} from "./features/cells.ts";
import type {} from "./features/remote.ts";
import type {} from "./features/autorun.ts";
import type {} from "./features/preload.ts";
import type {} from "./features/degradations.ts";
import type {} from "./features/checks.ts";
import type {} from "./features/hints.ts";
import type {} from "./features/input.ts";
import type {} from "./features/input-live.ts";
import type {} from "./features/argv.ts";
import type {} from "./features/session.ts";
import type {} from "./features/stored.ts";
import type {
  CodeRange,
  EditorRung,
  ItemsDetail,
  LanguageInfo,
  Live,
  RunProgress,
  LoadMode,
  CoreKeys,
  ModelSnapshot,
  OutputSnapshot,
  PlaygroundEventMap,
  PlaygroundOptions,
  PlaygroundSnapshot,
  PlaygroundState,
  PlaygroundUpdate,
  Run,
  RunOptions,
  ActOptions,
  RunResult,
  StaticLines,
} from "./model/types.ts";
import { NO_CAPABILITIES } from "./queries/capabilities.ts";
import type { Provenance } from "./storage.ts";
import type { Selected } from "./store.ts";

export type { Manifest, Probe } from "../protocol/index.ts";
export { checkItem } from "../protocol/index.ts";
export { codeRangesOverlap } from "./code-range.ts";
export * from "./model/types.ts";

/**
 * What a model from `createModel()` and a `PlaygroundModel` both are (D117, D138): the core's members
 * and `feature()`, through which a feature's API is reached. A control's press gets one
 * (`Control.press`). A `PlaygroundModel` adds every feature's snapshot keys from the start.
 */
export interface Model extends EventTarget {
  readonly language: LanguageInfo | undefined;
  /**
   * The package is loaded; rejects with a `PlaygroundError`. A package that did not come is asked for
   * again at the reader's next turn, `run()` and `activate()`, and when the browser is `online`: from
   * then on `ready` is the promise of that attempt, so read it anew where the last one rejected.
   */
  readonly ready: Promise<void>;
  readonly state: PlaygroundState;
  /** Immutable; the same object until something changes. Also `getSnapshot()`. */
  readonly snapshot: ModelSnapshot;
  readonly load: LoadMode;
  readonly outputs: readonly OutputDecl[];
  readonly selection: CodeRange;
  /**
   * The code, with `\n` for each line break whatever the text given had (D38): a text set with
   * `\r\n` reads back with `\n`. Set: the site's write, silent, as `loadText(text)`: a foreign text
   * set again stays foreign, any other is the site's.
   */
  code: string;
  /**
   * Who wrote the code (D105). Foreign code (a share link, another user's program, a
   * collaborator's `applyChanges`) stays foreign when the reader edits it, until `reset()` or until
   * the site gives a text of its own (`loadText`). The site's `run()` of it fails with
   * `foreign-code` until the reader has pressed Run on it.
   */
  readonly provenance: Provenance;
  /**
   * Whether the code now (the composed document, its cells included) or the package is foreign:
   * a view the site wrote never draws what it gives (D109, D124). An output's own `foreign` says
   * it of the items it holds.
   */
  readonly foreign: boolean;
  readonly setup: string | undefined;
  readonly prelude: string | undefined;
  readonly tests: string | undefined;
  /** The name this playground has as a cell (D92). */
  readonly id: string | undefined;
  /** The accessible name the page gave the editor (the `label` option). */
  readonly label: string | undefined;
  /**
   * The cells that this one builds on (D92): models, or ids looked up among the cells of its root.
   * Their documents come before its own, in dependency order, each once; a change in one marks
   * this one's outputs stale. A cycle, a dependency in another language or an id with no cell
   * fails a run with `dependency-cycle`, `dependency-language` or `dependency-missing`.
   */
  readonly dependsOn: readonly (Model | string)[];
  /** Whether the reader cannot edit: `readOnly`, or the `none` rung, which implies it (D114). */
  readonly readOnly: boolean;
  /**
   * How much editor the playground has (D114): the `editor` option, `full` when it names no rung;
   * also the snapshot's `editorRung`. A view draws the code before the editor as that editor will,
   * wrapping lines only on `none` and `plain` (D106).
   */
  readonly editorRung: EditorRung;
  /**
   * Makes the code editable (D118): clears `readOnly` and, from the `none` rung, raises it to
   * `options.editor`, else `configure({ defaults: { editor } })`, else `full`, loading the editor
   * only then. The Edit control's press; a site may call it too.
   */
  edit(options?: { editor?: EditorRung }): void;
  /** Which outputs follow the code (`Live`). */
  readonly live: Live;
  /** The catalogue this playground's package comes from: its renderers, frames and messages. */
  readonly packages: PackageIndex;
  /**
   * Changes the code in place. `provenance` says whose the edits are: `foreign`, a collaborator's
   * (the default), or `reader`, made for the reader: `playground-change` tells of those as the
   * reader's. The offsets are into `code` as it reads now: a line break counts as one.
   */
  applyChanges(
    changes: readonly TextChange[],
    options?: { provenance?: "reader" | "foreign" },
  ): void;
  /**
   * Puts `text` in the editor as the site's own: its provenance is `site`, or `foreign` where the
   * site says the text is not its own (a stranger's program it fetched). Where it says neither, a
   * foreign text that a playground of the page holds or held stays `foreign`: a net for the last
   * 256, as they were given and as they were when other text replaced them. So does a text of the
   * site's own that a link held too, until the site says `site` of it. A site that keeps texts it read
   * from `code` keeps `provenance` beside each, and says `foreign` here of a foreign one. `code =` is
   * `loadText(text)`.
   */
  loadText(text: string, options?: { provenance?: "site" | "foreign" }): void;
  insertText(text: string, options?: { at?: "cursor" | "end" }): Promise<boolean>;
  /** Starts the engine and the language server; no output. `by`: the press of an Activate control (D115). */
  activate(options?: { by?: By }): Promise<void>;
  /**
   * Makes the language ready ahead of the reader, now (D175): `files` downloads what a press of Run
   * would, `engine` then starts it and leaves it waiting, told nothing of the page and shown
   * nowhere. Resolves with whether it is ready, or was started meanwhile; `false` where the page or
   * the browser does not let it (foreign code, a remote, Save-Data, another engine that waits,
   * `sandbox.autorun: "off"`), or a file did not come. It never rejects, and Run works as without it.
   */
  preload(stage: PreloadStage): Promise<boolean>;
  run(outputs?: string | readonly string[], options?: RunOptions): Run;
  /** Presses an item's button. */
  act(options: ActOptions): Promise<RunResult>;
  /**
   * Ends an output's run, or every run, as the Stop button does; an output not started yet is
   * skipped. The engine stays, so the next Run starts at once. One run alone: `run.cancel()`.
   */
  stop(output?: string): void;
  /**
   * Ends every run and gives the engine up. The engine stops, which frees its memory, once every
   * playground that shares it has given it up: at once where this is the only one. A playground
   * holds it again as soon as it runs, or asks the language server, again.
   */
  release(): void;
  /**
   * Puts the page's own text back, with its input, clears the outputs and forgets what is stored.
   * `by`: the reader's press that caused it: `playground-change` then tells the change as theirs,
   * so that what a page bound to the code follows, else as the site's own. So does `undoReset()`.
   */
  reset(options?: { by?: By }): Promise<void>;
  /**
   * Takes the last `reset()` back while `snapshot.canUndoReset` (D171): the text it replaced,
   * whose it was (`provenance`: foreign text comes back foreign) and the reader's input. Nothing
   * runs, and the outputs stay empty. True if there was one to take back.
   */
  undoReset(options?: { by?: By }): Promise<boolean>;
  /**
   * Takes a step back in the editor's undo history, as its key does (D171): an edit of the reader's,
   * so a stranger's text comes back foreign. False where there is none (`snapshot.history`) and in a
   * read-only editor. `redo()` takes the step again.
   */
  undo(): boolean;
  redo(): boolean;
  /** Always answers: status `idle` before anything ran. */
  output(id: string): OutputSnapshot;
  /**
   * Whether `snapshot` is what the playground's own latest run gave, on the code as it is. An output's id asks
   * it of what that output shows: not while that is an earlier run's (`earlier`).
   */
  isCurrent(snapshot: string | OutputSnapshot | ItemsDetail): boolean;
  isStale(snapshot: OutputSnapshot | ItemsDetail): boolean;
  /**
   * Shows results from before, as a store or a build kept them, until a run replaces them. What it cannot take
   * (a snapshot of another shape, an output the package lacks) it leaves out and tells the console. The function
   * it returns takes back those of them that no run and no later `seed()` has replaced; a Reset does not show
   * them again either.
   */
  seed(snapshots: OutputSnapshot | readonly OutputSnapshot[]): () => void;
  /**
   * Names the file of proof states a build wrote for this playground (D199): while the code is the
   * one they were computed from, a step is answered from them and no engine starts.
   */
  publish(source: StatesSource): void;
  tokens(): readonly Token[];
  /** Lines of hidden code (setup, prelude, terminators) before the reader's code, as the package sees the document now. */
  readonly firstLine: number;
  /** An item's range (a place in the document the package saw) in code terms. */
  toCodeRange(range: Range, options?: { firstLine?: number }): CodeRange;
  /**
   * The editor goes into `host` (its shadow root); `defer` only says where, and it loads when first
   * needed. `lines` are those of the static code the page shows in `host` on `none`, of which the
   * core makes the features' `CodeLines` (D152). `page` is where the playground is in the page, by
   * default `host`: without a `locale` the package's titles are in the page's language there (D205).
   */
  attach(
    host: HTMLElement,
    options?: { defer?: boolean; editor?: EditorFactory; lines?: StaticLines; page?: Node },
  ): Promise<void>;
  detach(): void;
  focus(options?: FocusOptions & { at?: "start" | "end" }): void;
  /** The step a running output reports and when it began, for a status line. */
  progressOf(output: string): RunProgress;
  /**
   * Changes options of the live playground: each one but those that count once, at its beginning
   * (`PlaygroundUpdate`). `undefined` takes one away, and a value that says what is there already
   * changes nothing. The model keeps a copy of a list: change yours and give it again. The parts of
   * the program (`setup`, `prelude`, `tests`, `afterCode`, `files`, `dependsOn`) are options too;
   * `code` alone has a setter. A new `storageKey` loads that key's program, and a new `live`
   * produces what became live.
   */
  update(changes: PlaygroundUpdate): void;
  /**
   * Installs `feature` in this playground, once (its `needs` first), and gives its API. A model from
   * `createModel()` gets its features so. `configure({ features })` installs a site's own in every
   * playground whose options or language ask for it, and loads its code then; `use()` is for a
   * feature you have at hand, in this playground, now. Its name has a dot (`acme.grader`).
   */
  use<Api>(feature: Feature<Api>): Api;
  /** The API of the feature `name` if it is installed; loads nothing. */
  installed<N extends keyof FeatureApis>(name: N): FeatureApis[N] | undefined;
  /** The editor, once made; undefined on `none`. CodeMirror's own is reached with `editorExtensions`. */
  readonly editor: EditorAdapter | undefined;
  /** The API of the feature `name`, loading a built-in one first (`lsp`, `marks`, `storage`, …); a site's is the one it installed. */
  feature<N extends keyof FeatureApis>(name: N): Promise<FeatureApis[N]>;
  /**
   * Hears every event the playground dispatches, also a feature's whose name you do not know: for an
   * element or a wrapper of your own that passes them on. `event.preventDefault()` cancels a
   * cancelable one for the feature that dispatched it. For one event you know, `addEventListener()`,
   * which types its detail.
   */
  onEvent(listener: (event: CustomEvent) => void): Disposer;
  /**
   * A view shows this output: it stays current while live (`live="shown"`). Returns the release.
   * Not the `follow` feature, which produces an output where the cursor is (D159).
   */
  showing(output: string): () => void;
  /**
   * `listener` is called with nothing after a change, once per microtask at
   * most. The function is the same for the model's life.
   */
  readonly subscribe: (listener: () => void) => () => void;
  /** The snapshot now; one function for the model's life, as `subscribe` is. */
  readonly getSnapshot: () => ModelSnapshot;
  /** One part of the snapshot, identical while that part does not change. */
  select<T>(pick: (snapshot: ModelSnapshot) => T): Selected<T>;
  /**
   * Takes the model off the page for good: its runs end, its editor goes and its engine is given up. `ready`
   * and each call that answers with a promise reject from then on with a `PlaygroundError` (`cancelled`).
   */
  dispose(): void;
  /** `dispose()` at the end of the block of `using pg = createPlayground(…)`, where the browser has `Symbol.dispose`. */
  [Symbol.dispose](): void;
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
 * The playground of `createPlayground()`: the core, with every feature's snapshot keys from the
 * start, empty until the feature is in. A feature's methods are reached through `feature()`.
 */
export interface PlaygroundModel extends Model {
  /** Immutable; the same object until something changes. Also `getSnapshot()`. */
  readonly snapshot: PlaygroundSnapshot;
  readonly getSnapshot: () => PlaygroundSnapshot;
  /** One part of the snapshot, identical while that part does not change. */
  select<T>(pick: (snapshot: PlaygroundSnapshot) => T): Selected<T>;
}

/** The snapshot keys of the features, empty until one is installed. */
const EMPTY = {
  marked: [],
  markedAs: undefined,
  linkedAs: undefined,
  linked: [],
  hovered: undefined,
  pointed: undefined,
  bands: [],
  pinned: {},
  uses: [],
  usesError: undefined,
  diagnostics: [],
  capabilities: NO_CAPABILITIES,
  degraded: [],
  input: {},
  files: undefined,
  hints: undefined,
  checks: undefined,
  session: undefined,
  asking: null,
};

/**
 * The playground: the model core with the features' table and their snapshot keys, there from
 * the start, empty.
 */
class PlaygroundFacade extends ModelCore implements PlaygroundModel {
  /** `ready` for the core's of the same attempt. */
  #ready: { readonly core: Promise<void>; readonly all: Promise<void> } | undefined;

  /**
   * The core's table and the site's features (D124), read at each playground made: what the
   * options declare loads with the playground, and the first run waits for it.
   */
  static [FACADE](): Facade {
    return { rows: [...FEATURES, ...siteRows()], empty: EMPTY };
  }

  constructor(options: PlaygroundOptions) {
    super(named(options));
  }

  /** The package is loaded and the features the page's options name are installed. */
  override get ready(): Promise<void> {
    const core = super.ready;
    if (this.#ready?.core !== core) {
      // After the package: a package with a worker on the site's remote loads that feature.
      const all = core.then(() => this.whenInstalled());
      // A rejection nobody reads is not an unhandled one: `ready` is what reports it.
      all.catch(() => {});
      this.#ready = { core, all };
    }
    return this.#ready.all;
  }

  override get snapshot(): PlaygroundSnapshot {
    return super.snapshot as PlaygroundSnapshot;
  }

  declare readonly getSnapshot: () => PlaygroundSnapshot;

  override select<T>(pick: (snapshot: PlaygroundSnapshot) => T): Selected<T> {
    return super.select(pick as (snapshot: CoreKeys) => T);
  }
}

/**
 * `options`, whose `features` (D153), if any, name features of the site's (`configure({ features })`);
 * else a `TypeError` that names the first that does not. The model checks the rest (`options.ts`).
 */
function named(options: PlaygroundOptions): PlaygroundOptions {
  const { features } = own(options ?? {});
  if (!Array.isArray(features)) return options;
  const unknown = features.find((name) => !siteSettings.features.some((f) => f.id === name));
  if (unknown !== undefined)
    throw new TypeError(
      `createPlayground({ features }): ${JSON.stringify(unknown)} is no feature the site registered with configure({ features })`,
    );
  return options;
}

/**
 * Makes a playground. Nothing is fetched until it is asked for, apart from the package's manifest and
 * grammar. An option there is none of, and a value that does not fit, is a `TypeError`.
 */
export function createPlayground(options: PlaygroundOptions): PlaygroundModel {
  return new PlaygroundFacade(options);
}
