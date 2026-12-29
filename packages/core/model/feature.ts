/**
 * Features (docs/plan.md D117, D137): what a playground has beyond the model core (the language
 * server's session and queries, storage, share links, cells, marks, examples, the remote's
 * state) is a feature. A feature is page code: it does what the site's own script can do. It
 * reaches the model through one host, `FeatureHost`, grouped by concern, the same for the
 * framework's own features and a site's. What the framework keeps to itself (a start, a document sync,
 * the code's provenance and the rest that `docs/architecture.md` lists with its reasons) is not
 * on it: a feature of the core's own table that needs one gets a second argument
 * (`./core-port.ts`).
 *
 * `use(feature)` installs one on a model, once; `feature(name)` gives its API, loading a
 * built-in one by its row of the core's table (`../features/table.ts`). A site that bundles
 * `createModel` names the features it wants and its bundle holds those and no other.
 *
 * Every function a feature hands its host is called through one guard (D229): what it throws is reported
 * with the feature's name, and the playground goes on as if it had given nothing. Three go by their
 * meaning, which their comments say: `document.contribute`, `run.beforeRun` and `hold`.
 *
 * From 1.0.0 this interface is as stable as the rest of the API: a member is not removed or
 * changed in a minor release, and a member is added only in a minor one (semver). Each member
 * has a user: a built-in feature of `../features/`, a site's feature of the consumer sites, or it
 * is the site's counterpart of a power a built-in feature has and the kernel does not reserve; its
 * comment names it (D117).
 */

import type { EditorState, Extension } from "@codemirror/state";
import type { By, MethodHandler } from "../../kernel/index.ts";
import type {
  Manifest,
  PageNotification,
  PageRequest,
  PlaygroundError,
  Trigger,
  WorkerMethod,
} from "../../protocol/index.ts";
import type { TextChange } from "../changes.ts";
import type { EditorAid } from "../editor.ts";
import type { ReadersCode } from "../editor/code.ts";
import type { Provenance } from "../storage.ts";
import type { PlaygroundEvents } from "./events.ts";
import type { Model } from "../facade.ts";
import type { PlaygroundOptions, PlaygroundUpdate, RunOptions } from "./types.ts";

/** Undoes what a hook registered. */
export type Disposer = () => void;

/** The options that one `update()` changed, by name (`FeatureHost.onOptions`). */
export type ChangedOptions = ReadonlySet<keyof PlaygroundUpdate>;

/** What puts back what a hook of `onReset` took away (D171); nothing where it took nothing. */
export type ResetUndo = void | (() => void | Promise<void>);

/**
 * The part of the snapshot a feature owns. A built-in feature's keys sit at the top of the
 * snapshot (they are the keys of today's snapshot); a third party's are under
 * `snapshot.ext[feature.name]`. `set` replaces the keys it names and tells the listeners.
 */
export interface Slice<T extends object> {
  /** Counts the changes of its keys in the snapshot, the derived ones too. */
  readonly version: number;
  /** The keys as they were set, without what `derive` gives. */
  get(): T;
  set(next: Partial<T>): void;
}

/** A change of the code, or of what the document is made of, that a feature may follow. */
export interface CodeChange {
  readonly code: string;
  /**
   * Who made it: `reader`, typing or an edit they asked for (Format, an example); `site` (`code`,
   * `loadText()`, `reset()`, `insertText()`); or `foreign`, nobody on this page: the text came from elsewhere (a collaborator's
   * `applyChanges()`, a link, the store). What the store gives may be the reader's own program of
   * an earlier visit: whose a text is says the playground's `provenance`, not `by`. The same with
   * an editor or without.
   */
  readonly by: "site" | "reader" | "foreign";
  /**
   * `editor`: an edit, made in the editor or as the editor would make it (typing, a paste, Format,
   * `insertText()`, `applyChanges(…, { provenance: "reader" })`); `model`: code set whole, or text
   * from elsewhere. The same with an editor or without.
   */
  readonly from: "editor" | "model";
  /**
   * The edits that made it, as one set on the code of the change before (D157): applying them to
   * that code gives `code`, however many edits the editor made in between. Present for an edit the
   * editor reported: the reader's, one made for them (Format, a rename,
   * `applyChanges(…, { provenance: "reader" })`) and `insertText()`; and for a collaborator's
   * (`applyChanges()`, text an editor took from elsewhere; D206). Absent for code set whole (`code`,
   * a share link, the store) and for an editor whose reports do not add up: what follows the code (a
   * note's place) moves by them, and starts again without them.
   */
  readonly changes?: readonly TextChange[];
}

/**
 * One piece of the document before the reader's own: a cell this one builds on. `provenance`
 * says who wrote it; absent, or any word but `site` and `reader`, means `foreign`, so a part that
 * does not know is never taken for the site's own (D109, D115). The same holds for an `AfterPart`
 * and a `FilePart`.
 */
export interface DocumentPart {
  /** What a message calls it: a cell's id or label. */
  readonly name: string;
  readonly setup?: string | undefined;
  readonly prelude?: string | undefined;
  readonly code: string;
  readonly provenance?: Provenance | undefined;
  /** `performance.now()` when its text last changed, for the admission a press carries (D115). */
  readonly since?: number | undefined;
  /**
   * The part ran in this run's environment already (D145): the text a run evaluates leaves it out,
   * and an output that keeps a session gets that text with the run. The language
   * server's document still holds it.
   */
  readonly inSession?: boolean | undefined;
  /**
   * The part is only for reading (D201): a cell of the same session that comes earlier on the page.
   * The editor and the language server's document hold it, so a name it defines is known. No run
   * sends it, it is not in the document's hash, and its provenance decides nothing.
   */
  readonly reading?: boolean | undefined;
}

/**
 * Hidden text after the reader's code (D152): what a run evaluates and the language server reads
 * end with it, after a line break and the manifest's terminator; the editor never shows it.
 * `provenance` says who wrote it; absent means `foreign` (D109, D115).
 */
export interface AfterPart {
  /** What a message calls it. */
  readonly name: string;
  readonly code: string;
  readonly provenance?: Provenance | undefined;
  /** `performance.now()` when its text last changed, for the admission a press carries (D115). */
  readonly since?: number | undefined;
}

/**
 * A file beside the reader's code (D152): every worker is told it with the document, for its checks and
 * its runs (D179). The document's text holds no file. `provenance`
 * says who wrote it; absent means `foreign`, so a file counts for the engine's place and the
 * admission as a part of the document does (D109, D115).
 */
export interface FilePart {
  /** Its path, as the worker reads it: 1 to 256 characters. */
  readonly name: string;
  readonly text: string;
  readonly provenance?: Provenance | undefined;
  /** `performance.now()` when its text last changed, for the admission a press carries (D115). */
  readonly since?: number | undefined;
  /**
   * Another playground makes it, so its text changes as the reader works (D262), and a result that is of another text
   * is stale. `old`: what it was made of has changed since. Absent: the file is taken to stay as it is.
   */
  readonly made?: "new" | "old" | undefined;
}

/** What a feature adds to the reader's document, or why that cannot be done. */
export interface DocumentContribution {
  /** Parts before the reader's code: the cells it builds on. */
  readonly before?: readonly DocumentPart[] | undefined;
  /** Hidden text after the reader's code, in order: the suffix a run and the language server read. */
  readonly after?: readonly AfterPart[] | undefined;
  /** Files beside the reader's code, earlier first: told with the document, never in its text. */
  readonly files?: readonly FilePart[] | undefined;
  /** A run refuses with it (a cycle, a dependency in another language). */
  readonly error?: PlaygroundError | undefined;
}

/** A feature's contribution to the document, once given (`host.document.contribute`). */
export interface Contribution {
  /**
   * What it gives changed: the document is composed again, and what follows the document (the
   * engine's place, the live outputs, the worker's text, the snapshot) follows.
   */
  invalidate(): void;
  /** Takes it out of the document. */
  remove(): void;
}

/**
 * The document as the package sees it: the parts features contribute, then setup, prelude and
 * the reader's code, in one text.
 */
export interface ComposedDocument {
  readonly text: string;
  /** The document's line (from 0) where the reader's code starts. */
  readonly firstLine: number;
  /** The offset where the reader's code starts. */
  readonly codeStart: number;
  /** The offset where the reader's code ends and the `after` parts start (the text's length without any). */
  readonly codeEnd: number;
  /** The offset where the contributed parts end and the playground's own document starts (0 without any). */
  readonly usesEnd: number;
  /** The lines the contributed parts take. */
  readonly usesLines: number;
  /** What an output's staleness compares: of the text, and of the files that another playground makes (`FilePart.made`). */
  readonly hash: string;
  /** Who wrote it: its most foreign part, a part that does not say counting as `foreign` (D109, D115). */
  readonly provenance: Provenance;
}

/**
 * What a run gives its output up front (D84, D91): the input text, the program's arguments, the
 * options chosen. A session is the model's to name (D145): a hook cannot give one.
 */
export type RunInputs = Pick<RunOptions, "stdin" | "argv" | "options"> & {
  readonly session?: never;
};

/**
 * A worker's request that a feature answers while a run waits (D145): valid during
 * `playground/produce`, of a feature the host names at `initialize` (`playground/input`).
 */
export type RunRequest<P, R> = WorkerMethod<P, R> & {
  readonly kind: "request";
  readonly during: readonly ["playground/produce", ...string[]];
  readonly feature: { readonly side: "host"; readonly name: string };
  /** Not one whose answer goes with an object (`playground/canvas`). */
  readonly hands?: never;
};

/** What the handler of a run's request learns beside the parameters (`host.run.serve`). */
export interface RunServeContext {
  /** Aborts when the answer is no longer wanted: the worker cancelled, the run ended or timed out. */
  readonly signal: AbortSignal;
  /** The output whose run asks. */
  readonly output: string;
  /** The run's id, as the page sees it (`Run.id`, `playground-items`' `run.id`). */
  readonly run: string;
  /** Who started the run, as the kernel's admission judged it; never the event itself (D123). */
  readonly kind: "reader" | "site" | "auto";
}

/** What asked for an output: Run (`run`), the reader's edit (`change`), a view that shows it (`demand`). */
export type { Trigger };

/**
 * A start about to happen, which a feature may hold back (`host.hold`): a press of the reader's
 * (`reader`), the site's call (`site`), or an output that follows the code (`auto`), as the
 * kernel's admission judged it. The event or token itself stays with the kernel and the core's
 * own features (D123). `check`: it is to check the code (the language server's start, a step), not Run's (D125).
 */
export interface StartQuestion {
  readonly kind: "reader" | "site" | "auto";
  readonly check: boolean;
}

/** What an editor part is called with: the editor it is extended into, as it is now. */
export interface EditorContext {
  /**
   * Where the reader's code is in the editor's document (D213), which may hold the setup, the prelude
   * and other cells' text before it and a fixed text after it. A part asks it of each state it draws,
   * since the code moves when the text before it changes.
   */
  readonly readersCode: (state: EditorState) => ReadersCode;
  /** The editor features the playground turned off (`disable`). */
  readonly disabled: ReadonlySet<EditorAid>;
  /** The rung of the editor: a CodeMirror part exists on these two only. */
  readonly rung: "basic" | "full";
}

/**
 * The lines of the reader's code outside CodeMirror (D152): the browser's own field on `plain`, and
 * the static code on `none` and, on any rung, until its editor is there (D182). One element per
 * line, in order, that a `lines` part may mark and number, and
 * lines it may hide. The rung draws the lines again when the code changes (the reader's typing, a
 * site's call) and then calls the `onChange` listeners: a part reads `elements()` anew then and keeps
 * no element. The elements are in a shadow root; a part's sheet goes into `getRootNode()`. On
 * `plain` an element lies over its line of the field: what a part adds into it must not change its
 * height.
 */
export interface CodeLines {
  /** The lines' elements, line 0 first, a hidden line's too (not shown). A class or attribute a part sets is its own to remove. */
  elements(): readonly HTMLElement[];
  /**
   * Hides lines `from` to `to` (from 0, both included) from the reader: their text stays in the
   * code, which a run and the language server read. They follow edits around them; an edit that
   * reaches them or the line breaks around them is made and shows them from then on. The disposer
   * shows them again.
   */
  hide(from: number, to: number): Disposer;
  /** The number the reader sees for line `line` (from 0): counted from 1 over the lines shown; none for a hidden line. */
  number(line: number): number | undefined;
  /** Called after the lines were drawn again. */
  onChange(listener: () => void): Disposer;
  /**
   * Says `text` about line `line` (from 0) to a screen reader: on `plain` the field's description
   * holds it, with the number the reader sees; on `none` the code is read as it is drawn, and
   * this adds nothing. The disposer takes it back.
   */
  describe(line: number, text: string): Disposer;
}

/** What a `lines` part is called with: the rung it draws on, as it is now. */
export interface LinesContext {
  /**
   * `plain`: the browser's field (D120) and the static code before it, where nothing may change a
   * line's height; `none`: the static code (D114), also before CodeMirror is there (D182).
   */
  readonly rung: "plain" | "none";
  /** The editor features the playground turned off (`disable`). */
  readonly disabled: ReadonlySet<EditorAid>;
}

/** A feature's part of the editor, per rung. The model keeps it and applies it at every mount and every change of rung. */
export interface EditorPart {
  /**
   * `basic`, `full`: loaded once, then called for every editor that mounts and whenever its
   * context changes; the result is extended into that editor. Not loaded on `none` or `plain`.
   */
  readonly codemirror?: { load(): Promise<(context: EditorContext) => Extension> } | undefined;
  /**
   * `plain`, `none`: loaded once, then called with the lines of every field or static code that is
   * shown and whenever its context changes; the disposer it gives is called when they go, before
   * a call for new ones. On `basic` and `full` only a part that was there when the static code was
   * first drawn is loaded and called, until the editor is there (D182); a later one too if it says that
   * it is `still`: nothing it draws changes a line's size (D261).
   */
  readonly lines?:
    | {
        readonly still?: true;
        load(): Promise<(lines: CodeLines, context: LinesContext) => Disposer>;
      }
    | undefined;
}

/**
 * A row's parameters as a feature gives them: the host names the playground's own document
 * (`textDocument.uri`), so a feature leaves the URI out.
 */
export type FeatureParams<P> = P extends { readonly textDocument: infer D }
  ? Omit<P, "textDocument"> & { readonly textDocument?: Omit<D, "uri"> }
  : P;

/** What a feature's call says beside the parameters, read by name: nothing else reaches the connection. */
export interface EngineCallOptions {
  /** Who asks (D115): the event that caused it, or `"site"` (default) for the site's own call. */
  readonly by?: By | undefined;
  /** Aborting it cancels the request; the call rejects with an `AbortError`. */
  readonly signal?: AbortSignal | undefined;
  /** How long the worker may take, in ms; by default the row's own limit. */
  readonly timeoutMs?: number | undefined;
}

/** The package as a feature reads it (`FeatureHost.package()`): plain data, a copy made at each call. */
export interface PackageInfo {
  /** The manifest, as the kernel checked it. */
  readonly manifest: Manifest;
  /** The package's directory: a copy, so what a feature does to it is not the package's. */
  readonly base: URL;
  /** The variant of the package's workers this browser runs: 0 is the first, the one with every feature (D94). */
  readonly variant: number;
  /** The features each side named at `initialize` (D84): none until a worker has answered it. */
  readonly negotiated: Readonly<{ host: readonly string[]; worker: readonly string[] }>;
}

/** What a feature may touch: one host, grouped by concern, the same for the framework's features and a site's. */
export interface FeatureHost {
  /** The public model, nothing more. Used by every built-in feature. */
  readonly model: Model;
  /**
   * The playground's options as they are now: its own keys, frozen. `update()` changes some, so
   * a feature reads them when it needs them, not once, or hears of a change (`onOptions`). `code` is the
   * text it began with; the text now is `model.code`. Used by `argv`, `autorun`, `cells`,
   * `examples`, `follow`, `hints`, `input`, `lsp`, `marks`, `notes`, `session`, `share` and `storage`.
   */
  options(): Readonly<PlaygroundOptions>;
  /**
   * Called when `update()` changed options, with their names, once `options()` has the new values. A
   * feature that comes in because of the change, or was still loading, is told once it is in. Used by
   * `cells`, `hints`, `marks`, `notes`, `preload` and `storage`.
   */
  onOptions(listener: (changed: ChangedOptions) => void): Disposer;
  /**
   * The package once it is loaded (after `model.ready`), frozen; none before, or when it failed
   * to load. The variant and what was negotiated may change with the engine, so a feature reads
   * them when it needs them. Used by `degradations`, `examples` and `input`.
   */
  package(): PackageInfo | undefined;
  /**
   * Snapshot keys this feature owns, with their first values. `derive` gives the part that
   * follows the model without an event: it is called once when a change moved something (the
   * code, the state, an output, an option, what a feature keeps), and not when nothing did. It
   * reads another feature through that feature's API, never through `model.snapshot`: it may run
   * before what the other one `set` is in the snapshot. Used by `cells`, `degradations`, `diff`,
   * `input`, `input-live`, `lsp`, `marks`, `session` and `steps`.
   */
  slice<T extends object>(initial: T, derive?: () => Partial<T>): Slice<T>;
  /** The document a run, the admission and the language server read. */
  readonly document: {
    /**
     * Parts of the document before the reader's: each run and each admission sees the composed
     * text, and the most foreign part decides the engine (D109, D115). `get` is asked whenever
     * the document is composed; `invalidate()` says that what it gives changed. One that throws is as if
     * it gave that as its `error`: no run starts without the part. Used by `cells`,
     * `notes` and a site's feature that adds a part (`tests/consumers/vite/src/ext/count.ts`).
     */
    contribute(get: () => DocumentContribution | undefined): Contribution;
    /** Called with each change of the code. Used by `notes`, `steps` and `storage`. */
    onCode(listener: (change: CodeChange) => void): Disposer;
    /** The document as it is now. Used by `cells`, `lsp`, `session` and `steps`. */
    composed(): ComposedDocument;
    /**
     * The version of the document the worker heard last, whoever told it (the language server's session or
     * the model); none while it holds none. What the worker says of another version (`textDocument.version` of a
     * notification) is of a text the reader no longer has. Used by `steps` and a site's feature that
     * checks (`tests/consumers/vite/src/ext/count.ts`).
     */
    told(): number | undefined;
  };
  /** What a run starts with. */
  readonly run: {
    /**
     * Called when a run is about to start, once the engine is ready; the run waits for what it
     * returns, and a rejection fails it. It is told who asked, as the kernel's admission judged it:
     * the reader's press, the site's call or an output that follows the code (D123). The site's
     * counterpart of `CorePort.beforeRun`, which `session` uses with a question to ask before each
     * cell it runs first.
     */
    beforeRun(hook: (kind: "reader" | "site" | "auto") => void | Promise<void>): Disposer;
    /**
     * What an output's run gets up front (D91): called with what the call of `run()` named and
     * the hooks before this one gave; gives what the run sends. The call's own values should win.
     * An autorun's run takes nothing from it: it sends what its call named, the page's own (D123).
     * Used by `argv`, `input` and `session`.
     */
    inputs(hook: (output: string, given: RunInputs, trigger: Trigger) => RunInputs): Disposer;
    /**
     * Answers a worker's request that comes while one of this playground's runs waits (D145): the
     * handler is bound to each run's output, id and kind. Its row also names its feature at
     * `initialize` while the feature is installed; outside a run the request is refused. One
     * handler per row: a second is a `TypeError`. Used by `input-live`.
     */
    serve<P, R>(
      row: RunRequest<P, R>,
      handler: (params: P, context: RunServeContext) => NoInfer<R> | Promise<NoInfer<R>>,
    ): Disposer;
    /**
     * The session a run names now, as the worker hears it (D145): the `session` option, with
     * `:foreign` appended while the composed document is foreign; none without the option. Used by
     * `session`.
     */
    session(): string | undefined;
  };
  /** The outputs. */
  readonly outputs: {
    /**
     * Makes these outputs' results stale though the document is as it was: what they came from is
     * gone. Used by `session`. (An output is produced by `host.model.run()`.)
     */
    invalidate(ids: Iterable<string>): void;
  };
  /**
   * A question before a start (a run, an item's action, an output that follows the code, the
   * language server's start on a remote): `true` holds it back, and so does an error it throws. It can only
   * hold a start back; admission still decides. The site's counterpart of `CorePort.hold`, which `autorun` and `remote` use
   * with who asks, as the kernel judged it.
   */
  hold(question: (start: StartQuestion) => boolean): Disposer;
  /** The editor. */
  readonly editor: {
    /**
     * Adds a part to every editor of this playground, now and after a remake or a change of rung.
     * Used by `follow`, `lsp`, `marks`, `notes` and `steps`.
     */
    part(part: EditorPart): Disposer;
  };
  /** The package's workers, through the model's connection, under its rules. */
  readonly engine: {
    /**
     * Sends a request about this playground's document and resolves with the answer. The host
     * names the document and says why it asks (D115). A row that runs the document
     * (`admits: "run"`, `produce` and `action`) is refused by the compiler and, cast past it, is a
     * `TypeError`: an output is produced with `model.run()`. Used by `session`, `steps` and a
     * site's feature (`tests/consumers/vite/src/ext/count.ts`).
     */
    call<P, R>(
      row: PageRequest<P, R, "none" | "check">,
      params: FeatureParams<NoInfer<P>>,
      options?: EngineCallOptions,
    ): Promise<R>;
    /** Sends a notification; nothing while no engine runs. Used by `session` and `steps`. */
    tell<P>(row: PageNotification<P>, params: FeatureParams<NoInfer<P>>): void;
    /**
     * Serves a method the workers send, on the connection there is now and on each later one.
     * Register it before the first start: a host feature is named at `initialize` only if a
     * handler serves it then. One handler per row. A row valid only during a request is a
     * `TypeError`: `run.serve()` answers one for a run. The site's counterpart of the handlers the
     * language server's session registers for the methods its worker sends (`lsp`). Used by
     * `steps`.
     */
    on<P, R>(
      row: WorkerMethod<P, R> & { readonly during?: undefined },
      handler: NoInfer<MethodHandler<P, R>>,
    ): Disposer;
    /**
     * Called each time the engine is ready, and again before a run or `activate()` uses it, so
     * once or more per start; the run and `activate()` wait for what it returns. Used by
     * `degradations`, `input` and `steps`.
     */
    onReady(hook: () => void | Promise<void>): Disposer;
  };
  /**
   * Dispatches an event on the playground, which the element forwards (`model.onEvent`). A
   * built-in feature's names start with `playground-`; a site's have a dot and do not
   * (`acme.graded`). Any other name, a platform event's (`click`, `input`, …) among them, is a
   * `TypeError`. Only `cancelable` is taken from `init`. False when a listener cancelled it. Used
   * by `input`, `input-live`, `lsp`, `marks` and a site's feature.
   */
  emit<K extends keyof PlaygroundEvents>(
    name: K,
    detail: PlaygroundEvents[K],
    init?: { readonly cancelable?: boolean },
  ): boolean;
  /**
   * A state the snapshot lists (`snapshot.states`) while `holds()` says so; it is asked at each
   * change of the snapshot. A site's state is its feature's vendor (the name before the dot), two
   * hyphens and a lower-case CSS identifier (`acme--graded`, `:state(acme--graded)`), so it never
   * takes a built-in name; a built-in feature's is the identifier alone. Another name, one held
   * already, or a call after `dispose()` is an error. Used by `input-live` and a site's feature.
   */
  state(name: string, holds: () => boolean): Disposer;
  /**
   * Called when the playground is reset (`reset()`): the code is the page's again. `reset()` waits
   * for what it returns. Used by `input`, `notes`, `session` and `storage`.
   *
   * What it gives, if a function, puts back what the hook took away: `undoReset()` calls it once
   * the text is back, whatever the other features' do (D171). One given at once, not by a promise,
   * also says that there was something to take away: the Reset can be undone though the code was the
   * page's already.
   */
  onReset(hook: () => ResetUndo | Promise<ResetUndo>): Disposer;
  /** Runs once when the model is disposed, before its connection closes, or after an `install` that throws. Used by `autorun`, `cells`, `follow`, `lsp`, `marks`, `notes`, `session`, `steps` and `storage`. */
  onDispose(run: () => void): void;
}

/** A feature: installed once per playground, with the same API after. */
export interface Feature<Api = unknown> {
  /** One per playground; built-in names have no dot, a third party's do (`acme.grader`). */
  readonly name: string;
  /** Installed first, in order: a site's features or the core's (`cellsFeature`, …). */
  readonly needs?: readonly Feature[];
  /** What throws here comes out of `use()`, and all that the host was given before is taken back (D229). */
  install(host: FeatureHost): Api;
}

/**
 * The API of each feature by its name, filled in by the feature's own module (interface
 * augmentation): `feature("lsp")` type-checks only once that module is in the program. A site's
 * feature augments it from its own module, under its name with a dot.
 */
// biome-ignore lint/suspicious/noEmptyInterface: augmented by each feature's module
export interface FeatureApis {}

/**
 * The keys a site's feature keeps in the snapshot (`host.slice`), by the feature's name: what
 * `snapshot.ext[name]` holds, as `FeatureApis` types `feature(name)` (D152). A site's feature
 * augments it from its own module, under its name with a dot.
 */
// Empty until a feature augments it; `Record<never, never>` adds no key.
export interface FeatureSlices extends Record<never, never> {}
