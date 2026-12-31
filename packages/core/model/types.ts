/**
 * The model's public types (docs/plan.md D117): options, the snapshot, runs and what the
 * language-server queries answer. The core (`./model.ts`) and the facade (`../facade.ts`)
 * share them; the features (`../features/`) import them from here.
 */

import type { By, EditorExtensionsSource, VariantOption } from "../../kernel/index.ts";
import type { ShownPart } from "../../data/attributes.ts";
import type { RemovedLine } from "../../data/diff-fence.ts";
import type { Marker } from "../../data/fence.ts";
import type { Note, SiblingFile } from "../../data/notes.ts";
import type { Preload } from "../../data/preload.ts";
import type {
  Checks,
  CodeRange,
  Fallback,
  ItemsDetail,
  OutputSnapshot,
  RangeInput,
  RunInfo,
  RunResult,
  SkippedVariant,
} from "../../data/snapshot.ts";
import {
  type OutputDecl,
  type OutputGroup,
  type ParamValue,
  PlaygroundError,
  type Position,
  type Diagnostic as ProtocolDiagnostic,
  type Range,
} from "../../protocol/index.ts";
import type { Cells, Use } from "../cells.ts";
import type { TextChange } from "../changes.ts";
import type { EditorAid, Keymap } from "../editor.ts";
import type { Token } from "../highlight.ts";
import type { Disposer, FeatureSlices } from "./feature.ts";
import type { Model } from "../facade.ts";
import type { Capabilities } from "../queries/capabilities.ts";
import type { Provenance, ProgramStorage } from "../storage.ts";
import type { Selected } from "../store.ts";

export type {
  Checks,
  CodeRange,
  ItemsDetail,
  OutputSnapshot,
  RangeInput,
  RunInfo,
  RunResult,
  Selected,
  Use,
};
export { PlaygroundError };

/** How much editor a playground has (D114). */
export type EditorRung = "none" | "plain" | "basic" | "full";

/**
 * `live`: which `change` and `demand` outputs stay current (protocol §5.1). A list may also name
 * outputs that run on Run: after the reader's first press of it here, each runs again when they
 * pause in typing (D193).
 */
export type Live = "shown" | "all" | "none" | readonly string[];

/** Where edits are kept: a name, or a `ProgramStorage` of the site's own. */
export type StorageOption = "none" | "local" | "session" | "indexeddb" | ProgramStorage;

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
  /** What goes in, as plain text: at each place where the reader goes on, the text to start from. */
  insertText: string;
  /**
   * Where the reader goes on in `insertText`, in the order they do so: between the brackets of a
   * call, say, then behind it. The cursor ends at the last (D207). Not there if it is just the end.
   */
  places?: readonly CompletionPlace[];
  filterText?: string;
  sortText?: string;
  /** The text `insertText` replaces, when the server says (in the reader's code). */
  range?: CodeRange;
  /**
   * What else the item changes in the code as it was when asked, such as the import that the name
   * needs (D187). Not there if the server has no such change, or gives it only for one item at a time.
   */
  changes?: readonly TextChange[];
}

/** A place in a completion's `insertText` where the reader goes on. */
export interface CompletionPlace {
  /** Offsets in `insertText`: the cursor goes to the first, and the others hold the same text. */
  ranges: readonly { from: number; to: number }[];
  /** The texts the server lets the reader choose from; the first is in `insertText`. */
  choices?: readonly string[];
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

/**
 * The package as a playground shows it. Its names and titles are in the playground's language
 * (`locale`) where the package or the site has them (D205); its ids are the package's.
 */
export interface LanguageInfo {
  id: string;
  name: string;
  aliases: readonly string[];
  outputs: readonly OutputDecl[];
  /**
   * Its groups of outputs, each shown under one name (D174); empty when it has none. As the package
   * wrote them, and so are the `parts` of an output: one written for a later version of the framework
   * may hold what this one does not read.
   */
  groups: readonly OutputGroup[];
  /**
   * The names of the examples that `list()` of `feature("examples")` gives, in its order: those that need no files,
   * arguments, hidden parts or tests beside their code (D236).
   */
  examples: readonly string[];
  /** What the first Run downloads, in bytes: with the language server, once the reader turned to the editor (D178). */
  download: number;
  license: string;
  /** The package comes from outside the site's own sources (D109 row 9): it has no download. */
  foreign: boolean;
  /** The package steps: a variant of its workers steps, checks or inspects (D95). */
  steps: boolean;
}

export interface PlaygroundState {
  /** The manifest and the grammar. */
  package: "loading" | "loaded" | "failed";
  /** The editor is drawn; never with `editor="none"`. */
  editorReady: boolean;
  /** `starting`: the files are here and the workers start. */
  engine: "idle" | "loading" | "starting" | "ready" | "restarting" | "failed";
  /**
   * This playground waits for the engine that is `loading` or `starting`: its run or `activate()` asked for it.
   * Absent where only another playground that shares the engine did.
   */
  awaitsEngine?: true;
  /**
   * `none`: the package has no language server. `off`: it does not run; one with a worker of its own
   * waits for the reader to turn to the editor (D178). `starting`: workers run, `initialize` not yet
   * answered.
   */
  server: "none" | "off" | "starting" | "ready" | "failed";
  /**
   * The bytes that came and that are to come, while `engine` is `loading`, while the files of a language server that is `starting` come (D178),
   * and while a run or the server waits for a lazy file (D189).
   */
  download?: { loaded: number; total: number };
  /** What the package's workers run on, once the engine is ready. */
  runtime?: "wasm" | "js";
  /** Why the first variant of the package did not run, where another does (`snapshot.variant`). */
  fallback?: Fallback;
  /** A run waits for the package, whose index or manifest is on its way, or for a feature's file: `stop()` ends the wait. */
  waiting?: true;
  /** Output ids. */
  running: readonly string[];
  stale: readonly string[];
  /**
   * The outputs that run on Run and will run by themselves once the reader pauses in typing (`live`,
   * D193); absent while none waits.
   */
  due?: readonly string[];
  /**
   * The language did not come to an end of checking this playground's text, or crashed at it, and was
   * restarted without it (D208, D233). It is given the text again once that changes, or for a run that somebody asks for.
   */
  stuck?: true;
  /**
   * The reader's edits are not being kept, though the page names a `storage` (D246); absent while they are.
   * `failed`: the store refuses or does not answer, the browser gives none, or the code that keeps them did not
   * load. `conflict`: the store holds a version that the reader has not seen here, such as one from another
   * tab. It is left as it is until they choose (`keepThis()` or `showOther()` of `feature("storage")`).
   */
  notKept?: "failed" | "conflict";
  /**
   * The page's address has a program for this playground (`share`) that cannot be opened (D246). Until the
   * reader or the site changes the code.
   */
  linkFailed?: true;
  /**
   * The page's address got another program for this playground while the page was open, and the reader has work here,
   * which stays (D270). A reload opens the link. Until the code changes, or the address does again.
   */
  linkWaits?: true;
  /**
   * The code belongs to an example of the package that has more than its code, and the rest is not here (D263): a link or
   * the store named one that the package no longer has or that cannot stand beside the page's own parts, or a file
   * did not load. Until another program is there.
   */
  exampleFailed?: true;
  /** What belongs to the example of this name beside its code is on its way: the reader or a link asked for it (D263). */
  exampleLoading?: string;
  /** Why something is `failed`, or the engine restarted last. */
  error?: PlaygroundError;
  /**
   * Why there is no editor where the reader is to have one: its code did not load. It is asked for again
   * at their next turn to the code, and once when the browser is `online`. The rest works without it.
   */
  editorError?: PlaygroundError;
  /** The site's remote, when this playground has one (D93). */
  remote?: RemoteState;
}

/**
 * The variant the engine chose (D8, D160), the snapshot's `variant`: chosen once, at its first
 * start, by the requirements and probes of each variant in the package's order, and kept across
 * restarts. Its runtime is `state.runtime`, and why the first did not run `state.fallback`. With no variant
 * possible there is none: the engine is `failed` with the error `no-variant`, whose text says why
 * of each variant and whose `requires` names what was unmet.
 */
export interface VariantState {
  /**
   * Its index in each worker's `variants` (a worker with fewer runs its last). When no variant runs
   * here and the site's remote took the workers, the last one's, which `skipped` names too.
   */
  index: number;
  /** Where the code a run evaluates goes: the reader's browser, or the site's remote (D93). */
  where: "browser" | "remote";
  /** What it lacks, in the package's words (`variants[].lacks`); none on the remote. */
  lacks: readonly string[];
  /** Each better variant the engine passed over, in order, and why. */
  skipped: readonly SkippedVariant[];
}

/**
 * This playground and the remote the site operates (D93): where its code runs, and whether the
 * reader has agreed that it goes there. They agree once for a language's playgrounds, and the text of each goes there
 * once they turn to it, by Run or in its editor (D249). Present only when the playground has a remote.
 */
export interface RemoteState {
  /** Its name in `configure({ remotes })`. */
  name: string;
  /** The remote's host, which the consent notice names. */
  host: string;
  /**
   * The next press of Run sends the code there for the first time since the reader opened the page: a
   * button that runs this playground names `host`. Before the reader agreed, its press is the agreement (`names`); after that,
   * in another playground, it asks nothing, also where they agreed to a check alone. Absent where the site agreed for its readers, and where Run stays in the browser.
   */
  namesHost?: true;
  /**
   * `unused`: the engine runs in the browser. `consent`: the next run sends the code to the
   * remote and the reader has not agreed, or said no in this playground and agreed in another one since (`asks` counts
   * the presses that were held back).
   * `idle`: agreed, and nothing of this playground is there: the reader has not turned to it yet, or
   * nothing runs there, also once the remote ended an engine that nobody used. It goes there
   * when the reader runs it or goes into its editor (a click, a tap, a key or their Tab, not a script's focus). What
   * the remote ended starts again when the editor gets the focus, a key or a press, the code changes or it runs. `connecting`, `queued` (at the place `queued` in its line),
   * `connected`; `refused`: the remote said no or went away (`error` says why; `retrySeconds`
   * when it asked to wait).
   */
  status: "unused" | "consent" | "idle" | "connecting" | "queued" | "connected" | "refused";
  /** While `consent`: how many presses were held back for the reader's agreement. */
  asks?: number;
  /**
   * While `consent`: the reader said no to the question (`decline()` of the feature `remote`), so it is put away. It goes with the next
   * press that is held back and, with only the language server on the remote, once they agree in another playground: then ask again.
   */
  declined?: true;
  /**
   * While `consent`: the question is whether to send the code to it for checking as it is typed, not for a run. So
   * it is where no worker that runs the outputs is on the remote (D125) and Run is not held, and where the reader's last
   * press was to check the code: Step, or `activate()` by it. A yes to it runs nothing: outputs that follow the code
   * and the site's own `run()` wait for the reader's first Run, which asks if its button does not name the host. In a language whose outputs all follow the code, the question is about running it.
   */
  check?: true;
  /** While `queued`: the place in the line, 1 for the next one in. */
  queued?: number;
  /** While `refused` in maintenance or for room: when to try again, in seconds. */
  retrySeconds?: number;
  /**
   * While `refused`, after the remote took away a worker that ran: the page asks once more by itself, about
   * this many seconds after the refusal. Nothing runs again without the reader (D226).
   */
  again?: number;
}

/** An output's last run, as a status line needs it. */
export interface RunProgress {
  /** The step it reports, while it runs. */
  step?: string;
  /** When it began (`Date.now()`). */
  since?: number;
  /** Who asked for it: `auto` is no press and no call, an output that follows the code. */
  by?: RunInfo["by"];
  /**
   * It follows the reader's typing, the code or a control of the page (`run()` with `live`): its result
   * is drawn in the place of the last one, and nothing says that it runs or how it ended.
   */
  live?: true;
  /** Such a run began less than a second ago: no button changes for it yet. */
  quiet?: true;
}

/** When an attached host gets its editor (`attach()`). */
export type LoadMode = "visible" | "idle" | "click" | "eager";

/**
 * The facts of a snapshot that belong to the model core: the document, the engine, the
 * outputs, and what a control reads of the package (D116, D117). The features own the other
 * keys (`PlaygroundSnapshot`).
 */
export interface CoreKeys {
  /** Counts the changes of the snapshot. */
  readonly version: number;
  readonly code: string;
  /** The page's own text, which Reset brings back: the option `code`, until `update({ code })` gives another. */
  readonly original: string;
  /** Who wrote the code (D105): the site, the reader, or a foreign source (a share link, another user). */
  readonly provenance: Provenance;
  /**
   * There is a Reset that `undoReset()` takes back (D171): until the reader edits, a run starts, or
   * anything else sets the code. False after a Reset that changed nothing.
   */
  readonly canUndoReset: boolean;
  readonly setup: string | undefined;
  readonly prelude: string | undefined;
  readonly tests: string | undefined;
  readonly state: PlaygroundState;
  /** The variant of the package's workers that runs, once the engine is ready (D160). */
  readonly variant?: VariantState | undefined;
  /**
   * The states the playground is in, sorted, for `:state()` (D137): the model's own (`loading`,
   * `failed`, `idle`, `activating`, `ready`, `restarting`, `running`, `stale`, `server-starting`,
   * `server-ready`, `fallback`) and those its features declare (`host.state`).
   */
  readonly states: readonly string[];
  /** One entry per declared output, and per output a snapshot was given for. */
  readonly outputs: Readonly<Record<string, OutputSnapshot>>;
  /** The step a running output reports, when it began, and who asked for it. */
  readonly progress: Readonly<Record<string, RunProgress>>;
  /** As of the last change: moving the caret alone does not notify. */
  readonly selection: CodeRange;
  /**
   * Whether the editor's undo history has a step back and one forth (D171); undefined without an
   * editor, on `plain`, and in a site's own editor that does not say.
   */
  readonly history: { readonly undo: boolean; readonly redo: boolean } | undefined;
  /** The package: its name and outputs, once it loaded (what a control draws from). */
  readonly language: LanguageInfo | undefined;
  /** The editor refuses edits: `readOnly`, or the `none` rung. */
  readonly readOnly: boolean;
  /** How much editor the playground has (D114): the `editor` option, `full` when it names no rung. */
  readonly editorRung: EditorRung;
  /** The editor's key bindings: what the reader chose (D191), else the `keymap` option. */
  readonly keymap: Keymap | undefined;
  /** A link may carry the code: the `share` option. */
  readonly share: boolean;
  /** Long lines wrap: what the reader chose (D191), else the `wrap` option, else the language's `editor.wrap`. */
  readonly wrap: boolean;
  /**
   * The editor features and server requests that are off: the words `disable` names, and
   * `line-numbers` where the language has none (D259).
   */
  readonly disable: readonly EditorAid[];
  /**
   * The parts that stand fixed beside the code (D197), with their text and colouring: the prelude
   * and the text after the code, each only if the page shows it and has one.
   */
  readonly fixed: FixedParts;
  /** How many examples `feature("examples")` lists. */
  readonly examples: number;
  /**
   * A feature of a third party keeps its keys here, under its name (D117), typed by `FeatureSlices`
   * (D152); absent until one has keys.
   */
  readonly ext?: { readonly [K in keyof FeatureSlices]?: Readonly<FeatureSlices[K]> };
}

/** The keys of the `lsp` feature (D85, D117): empty until it is installed. */
export interface LspKeys {
  readonly diagnostics: readonly Diagnostic[];
  /** What the language server answers now: every one false until it is ready (D85). */
  readonly capabilities: Capabilities;
}

/** The keys of the `cells` feature (D92, D117). */
export interface CellsKeys {
  /** The cells this one builds on that exist now (D92), in the order named, then those that make its files (D262). */
  readonly uses: readonly Use[];
  /** Why the cells it builds on cannot be joined, or a file not made: a cycle, another language, a missing cell or output. */
  readonly usesError: { code: string; message: string } | undefined;
}

/**
 * A source range that parts of an output map to, and its band's number (1 to 8, docs/plan.md
 * D90). The range is in the reader's code, lines from 0, as the run saw it: a part of an output
 * has its band by the same numbers, whatever the reader typed since.
 */
export interface Band {
  readonly n: number;
  readonly range: Range;
}

/** The keys of the `marks` feature (D39, D52, D90, D117). */
export interface MarksKeys {
  readonly marked: readonly CodeRange[];
  /** What `mark()` was given last, if that was a notation (D261) and no ranges. */
  readonly markedAs: string | undefined;
  readonly linked: readonly CodeRange[];
  /** As `markedAs`, of `link()`. */
  readonly linkedAs: string | undefined;
  /** The range the pointer is over in the editor. */
  readonly hovered: CodeRange | undefined;
  /** The place in the editor that the reader went to last, with the pointer over it or with the cursor (D268). */
  readonly pointed: CodeRange | undefined;
  /** With `bands`: each distinct source range the outputs map to, in the order of the code. */
  readonly bands: readonly Band[];
}

/** The keys of the `diff` feature (D90, D117): the outputs a reader pinned, by output id. */
export interface DiffKeys {
  readonly pinned: Readonly<Record<string, OutputSnapshot>>;
}

/** The keys of the `degradations` feature (D94): empty until the feature is installed. */
export interface DegradationsKeys {
  /**
   * The features the package's first variant declares that the variant this browser runs
   * lacks; empty when it runs the first, or the variants declare the same.
   */
  readonly degraded: readonly string[];
}

/**
 * The keys of the `steps` feature (D95): absent while it is not loaded, as for a package that
 * declares no stepping.
 */
export interface StepsKeys {
  /** The reader's code before the step position, from its start; none while nobody steps. */
  readonly checked?: CodeRange | undefined;
  /** The ranges of the reader's code the worker is still checking (`playground/checking`). */
  readonly checking?: readonly CodeRange[];
}

/** What an output can ask the reader for up front (D91). */
export type InputKind = "stdin" | "argv" | "options";

/** What one output is given up front (D91): the text of each field. Outputs that take the same have what the reader gave any of them. */
export interface InputValues {
  /** The fields the page asked for (its `inputs`): the view draws these, as far as the output declares them. */
  readonly kinds: readonly InputKind[];
  readonly stdin: string;
  /** The command line, as typed; the run gets it split into arguments. */
  readonly argv: string;
  /** The options that the reader chose, else those that the page's `args` name (D264): an option's id and one of its values' ids. */
  readonly options: Readonly<Record<string, string>>;
  /** Each parameter that the output declares (D255), by its id: the reader's value, else the page's, else the default. */
  readonly params: Readonly<Record<string, ParamValue>>;
  /**
   * A program that finds `stdin` empty can ask while it runs (D97, D177): the variant that runs, or
   * the remote, declares `input`. The view says so in the empty field.
   */
  readonly asks: boolean;
}

/** The keys of the `input` feature (D91): by output id, for each output that asks for input. */
export interface InputKeys {
  readonly input: Readonly<Record<string, InputValues>>;
}

/**
 * Why a session's environment is gone (D98): a run took longer than its limit (`ms`), or the
 * engine stopped for another reason.
 */
export interface SessionLost {
  readonly cause: "timeout" | "crash";
  /** The limit that was passed, for `timeout`. */
  readonly ms?: number;
}

/** What a playground in a session says of it (D98). */
export interface SessionState {
  /** The session's name, as the page gave it. */
  readonly name: string;
  /** The runs the session's environment has had, all its playgrounds together. */
  readonly runs: number;
  /** This playground's own latest run in it (1 is the environment's first run), if it has one. */
  readonly run?: number;
  /** The code changed since that run. */
  readonly edited: boolean;
  /** The environment is gone: its outputs are stale, and the next run starts a fresh one. */
  readonly lost?: SessionLost;
}

/** The key of the `session` feature (D98): none without `session`. */
export interface SessionKeys {
  readonly session: SessionState | undefined;
}

/**
 * A running program's request for a line (`playground/input`, D97): what the reader is asked and
 * where. A page with its own interface reads it and answers with `feature("input-live").answer()`.
 */
export interface Asking {
  /** The output whose run asks. */
  readonly output: string;
  /** The run that asks (`Run.id`). */
  readonly run: string;
  /** What the program said before it asked; empty if nothing. */
  readonly prompt: string;
  /** The reader's own press started the run: the line takes the focus when it opens. */
  readonly focus: boolean;
  /** The playground's own line is drawn: no listener cancelled `playground-ask`. */
  readonly line: boolean;
  /** The run's hold is spent (D145): its time limit runs while it waits, and may end it. */
  readonly timed: boolean;
}

/** The key of the `input-live` feature (D97): the request a run waits on, or `null`. */
export interface AskingKeys {
  readonly asking: Asking | null;
}

/**
 * The key of the `notes` feature (D96, D164): `undefined` while it is not loaded, as for
 * a playground with no `notes`, `afterCode` or `files`.
 */
export interface NotesKeys {
  /** The files beside the code, each with a file's relative path; of two that clash, the first (a run refuses both). */
  readonly files: readonly Readonly<SiblingFile>[] | undefined;
}

/** What an exercise shows the reader now, of the `hints` and the `solution` its page wrote (D172). */
export interface HintsState {
  /** The hints the reader opened, the first first. */
  readonly shown: readonly string[];
  /** How many are left to open. */
  readonly left: number;
  /**
   * The page's solution and whether the reader has it open; `undefined` where the page wrote none.
   * `used`: the reader made it the code, and nothing has changed the code since.
   */
  readonly solution:
    | { readonly text: string; readonly shown: boolean; readonly used: boolean }
    | undefined;
}

/**
 * The key of the `hints` feature (D172): `undefined` while it is not loaded, and for a playground
 * whose page wrote no hint and no solution.
 */
export interface HintsKeys {
  readonly hints: HintsState | undefined;
}

/** The key of the `checks` feature (D193). */
export interface ChecksKeys {
  /**
   * What the page's tests came to on the code as it is; `undefined` before they ran, while they
   * run, once the code or the tests changed, and where a run of them did not end by itself.
   */
  readonly checks: Checks | undefined;
}

/**
 * Everything a view draws, immutable: the same object until something changes
 * (`Object.is`), and every part that did not change keeps its identity. The facade has every
 * key from the start, a feature's empty until it is installed (D117).
 */
export type PlaygroundSnapshot = CoreKeys &
  LspKeys &
  CellsKeys &
  MarksKeys &
  DiffKeys &
  DegradationsKeys &
  InputKeys &
  SessionKeys &
  AskingKeys &
  NotesKeys &
  HintsKeys &
  ChecksKeys &
  StepsKeys;

/**
 * A bare model's snapshot (`Model`): the core's keys, and a feature's keys once that feature is in
 * (D117). A `PlaygroundModel` has every key from the start (`PlaygroundSnapshot`).
 */
export type ModelSnapshot = CoreKeys & Partial<Omit<PlaygroundSnapshot, keyof CoreKeys>>;

/**
 * A run: awaitable (it settles with the `RunResult`, as `run()` always did),
 * and an async iterable over the batches of items as they stream. A batch holds
 * all the items of its output so far; an iteration that lags or begins late
 * gets only the newest of each output, and always its final one.
 */
export interface Run extends Promise<RunResult>, AsyncIterable<ItemsDetail> {
  readonly id: string;
  /** Ends this run, as the reader's Stop does; the promise settles with status `cancelled` at once. */
  cancel(): void;
}

/** An item's button, for `act()`: which one, and who presses it. */
export interface ActOptions {
  /** The output that shows the item. */
  output: string;
  /** The item's `id`. */
  item: string;
  /** The action's `id` (`item.actions`). */
  action: string;
  /** What the package gave the button to send (the action's `args`), or a view's own. */
  args?: unknown;
  /**
   * The press that caused it (D115), or `"site"` (default); a foreign document needs a press on a
   * control that names the act.
   */
  by?: By;
}

export interface RunOptions {
  /** The page's own parameters for this run, any JSON (default: the option `args` of the playground). */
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
  /** The limit per step (default: each output's own). */
  timeoutMs?: number;
  /** Ends the run when aborted, as `cancel()` does (D180). */
  signal?: AbortSignal;
  /**
   * The run follows a control of your page, such as a slider (D274): its result is drawn in the place of
   * the last one, as after typing with `live="run"`. Stop appears once it has run for a second, and a
   * screen reader is not told of it.
   */
  live?: boolean;
  /**
   * Who asks (D115): the event that caused the call (`run(output, { by: event })`), or `"site"`
   * (default) for the site's own call. The kernel counts an event as the reader's only if it is a
   * trusted click, Enter, Space or Mod+Enter keydown, or `command` from a trusted click, younger
   * than 5 s, and used once; a foreign document runs only on a press of a control that names the
   * act. Any other word is a `TypeError`: a script has no reader's action to pass.
   */
  by?: By;
}

export interface PlaygroundOptions {
  /** A package id or alias. */
  language: string;
  /**
   * The language the page shows its interface in (D81), an IETF tag: the titles of the package's
   * outputs, options and examples are in it where the package or the site has them (D205), and the
   * package's worker is told it as LSP's `initialize.locale` (D84), by the playground that starts
   * the worker. By default the page's language where the playground is shown (`attach()`), before
   * that at `element`, else `<html lang>`, and it follows a change; without a page none.
   */
  locale?: string;
  code?: string;
  setup?: string;
  prelude?: string;
  /** The tests of an exercise, which the package's output for tests answers (D193). */
  tests?: string;
  /**
   * The page's own parameters for the outputs (D252): by an output's id an object with values for the parameters and
   * the options that the package declares for it (D255, D264), or any JSON that it documents. Every run of the output
   * is sent them, whoever starts it: the page, a button, a key, an edit that it follows. A run's own `args` stand in
   * place of the parameters, and its `options` go over the options. Live: new ones make the output's last result
   * stale, and one that follows the code is produced again. With `inputs`, the fields show them until the reader
   * sets others. A share link and storage never hold them.
   */
  args?: Readonly<Record<string, unknown>>;
  /**
   * The hidden parts that stand unfolded and read-only beside the code (D197): the prelude, and the
   * text after the code (`afterCode`). They are the program's and not the reader's: no edit, Reset,
   * storage, share link or `code` reaches them. Live: the editor is made again.
   */
  shown?: readonly ShownPart[];
  /**
   * This playground's name on the page (D191): in its share link (`share`), in the key its edits
   * are kept under (`storage`), and as a cell (D92), by which the other cells of its `cells` find it.
   * Names are plain words (`[A-Za-z][\w-]*`); the last playground to take a name holds it.
   */
  id?: string;
  /**
   * The cells whose documents come before this one's (D92): models, or ids looked up in `cells`.
   * Running this cell runs their code first, in dependency order, each once, in the one document.
   */
  dependsOn?: readonly (Model | string)[];
  /** The cells that `id` and `dependsOn` ids belong to (default: the page's; the element passes its root's). */
  cells?: Cells;
  /**
   * The session this playground's runs share with others of the same name (D145): an output that
   * keeps one remembers what earlier runs defined. A plain name, `[A-Za-z0-9][\w.-]{0,63}`; any
   * other is a `TypeError`. Foreign code runs in a session of its own (`<name>:foreign`), never
   * in the one the page's code built. `update({ session })` takes effect at the next run.
   */
  session?: string;
  /** Where the built directory is (default: `defaultBase()`). */
  base?: string;
  /** Playgrounds share an engine only within a scope (D63), a remote and a choice of variants. */
  scope?: string;
  /**
   * Where this playground's code runs (D93): `"off"`, or the name of a remote in
   * `configure({ remotes })`; absent, the site's `default` remote if it set one. Another
   * string, a URL included, is the error `remote-unknown`.
   */
  remote?: string;
  /**
   * Which of the language's variants may run here (D160), in place of what `configure({ variants })`
   * says of it: `"auto"` (all of them), `"single"` (those that need no threads), `"threads"` (those
   * that do, and no other in their place), or indices in its manifest, in its order. It only leaves
   * variants out: one whose requirement does not hold here stays unmet. With none left the engine
   * fails with `no-variant`, which says why, unless the site's remote takes the workers. Any other
   * value is a `TypeError`.
   */
  variant?: VariantOption;
  /**
   * The page marked this playground `autorun` (D123): it runs by itself, once, when it is near the
   * viewport, if its text is still the page's. `near` is the element whose box says where it is;
   * `code` is what the markup said when the element was parsed.
   */
  autorun?: { readonly near: Element; readonly code: string };
  /**
   * Make the language ready behind the page (D175): once it has loaded and the browser is idle, one
   * playground after the other in document order. `"files"` downloads what a press of Run would;
   * `"engine"` then starts it, waiting and told nothing, one on a page at a time. Default
   * `configure({ defaults: { preload } })`, else `"none"`. The site's choice, never content's.
   */
  preload?: Preload;
  live?: Live;
  /**
   * Whether a link can carry this playground's code: `#pg.<id>=…` in the page's address fills it,
   * `#pg=…` where it has no `id`, and `feature("share")` makes such a link. Off by default.
   */
  share?: boolean;
  storage?: StorageOption;
  /**
   * The key the edits are kept under: by default the page's path and query, then `#<id>` where the
   * playground has an `id` (D191). For a site that has to keep the keys it has, or moves a page; a
   * page with several playgrounds gives each an `id`.
   */
  storageKey?: string;
  /** What starts the engine besides Run (D61). */
  start?: "run" | "edit" | "focus";
  /**
   * The command line a run sends the outputs that take `argv` (D91): the site's own text (the
   * element's `argv` attribute, a fence's or `data-pg-argv`), never a share link's or the store's.
   * With `inputs`, the text of the `argv` field until the reader types in it.
   */
  argv?: string;
  /**
   * The input text a run sends the outputs that take `stdin` (D91, D152): the site's own text (a part
   * fence's `<template data-stdin>`, a script's option), never a share link's or the store's. With
   * `inputs`, the text of the `stdin` field until the reader types in it.
   */
  stdin?: string;
  /**
   * The playground shows the fields an output asks the reader for up front (D91): `true` for
   * every one the selected output declares, or a list of the kinds to show. Without it no field
   * is drawn, nothing stored or shared is applied, and a run sends only the page's `argv`.
   */
  inputs?: boolean | readonly InputKind[];
  /** The reader cannot edit. Live: the editor keeps its selection, scroll and history. */
  readOnly?: boolean;
  /**
   * How much editor the playground has (D114): `none` keeps the page's code as it is and
   * downloads no editor (read-only is implied), `plain` is the browser's own text field (D120),
   * `basic` is CodeMirror alone, `full` (the default) adds the language server's session and
   * what it draws. Live (`update()`): raising
   * the rung loads its chunk then, lowering it keeps the text.
   */
  editor?: EditorRung;
  /**
   * The editor's key bindings. At the start, what the reader chose with the control `keymap` before
   * stands over it; after that the later of the two holds (D191).
   */
  keymap?: Keymap;
  /**
   * Long lines wrap in CodeMirror (`basic`, `full`) instead of scrolling; `none` and `plain` always
   * wrap (D170). Live: the editor keeps its selection and history. At the start, what the reader
   * chose with the control `wrap` before stands over it; after that the later of the two holds (D191).
   * Unset, the language's own word holds (`editor.wrap` in its manifest).
   */
  wrap?: boolean;
  label?: string;
  disable?: readonly EditorAid[];
  /**
   * CodeMirror extensions for this playground's editor, after the site's `configure({
   * editorExtensions })` (D124): an array, or a lazy import of a module whose default export or
   * `extensions` are them. The `basic` and `full` rungs only. An edit one makes is the reader's if
   * it names a CodeMirror `userEvent` or answers their key or press at once; any other makes the
   * code foreign (D192).
   */
  editorExtensions?: EditorExtensionsSource;
  /**
   * The element this playground is for, so a site feature's `when` (D124) can read its attributes.
   * The element passes itself; a playground made in script has none.
   */
  element?: { getAttributeNames(): string[]; getAttribute(name: string): string | null };
  /**
   * The site's features this playground loads besides those whose condition holds (D124, D152):
   * their names, each one the site registered (`configure({ features })`). For a playground made
   * in script, which has no element whose attributes a condition reads. `createModel()` loads none:
   * it needs each installed with `use()` by its first run.
   */
  features?: readonly string[];
  /**
   * The notes the page's build answered beside the code (D96, D152): hover, completions,
   * highlights, hidden spans, as the build wrote them; the `notes` feature checks the list with its
   * schema, and a list it refuses is no notes. Loads the `notes` feature, as `afterCode` and `files`
   * do. The page's own text, like `argv`.
   */
  notes?: readonly Note[];
  /**
   * Hidden text after the code (D152), which a run and the language server read and the editor does
   * not show. Loads the `notes` feature. The page's own text, like `argv`.
   */
  afterCode?: string;
  /**
   * Files beside the code (D152), earlier first, by their paths, checked by their schema (a list it
   * refuses is none): a relative path each. A run with a name that is none is refused, and with two that are one
   * file, or one the other's directory. Loads the `notes` feature. The page's own text, like `argv`, but for one
   * that another playground makes (`from`, `output`), which has that one's text and provenance: with one it
   * loads `linked-files` too (D262).
   */
  files?: readonly SiblingFile[];
  /**
   * An exercise's hints (D172), in the order the reader opens them; an empty one is none. The
   * page's words to the reader, in Markdown, never part of the program: no run, server, store or link gets them.
   * Loads the `hints` feature, as `solution` does.
   */
  hints?: readonly string[];
  /**
   * An exercise's solution (D172), which the reader may open, compare with their code and put in
   * the editor; an empty one is none. The page's own text, like `hints`: never another reader's
   * program, which `loadText(text, { provenance: "foreign" })` shows. One the page knows as a
   * stranger's stays foreign when it is used (D115).
   */
  solution?: string;
  /** How long the cursor rests before an output that follows it is produced again, in ms (D95): 250 by default, 0 at once. Read by the `follow` feature. */
  followDelayMs?: number;
  /** A ceiling for a whole `run()`, in ms (default none): it can stop one sooner, and never extends an output's own `timeoutMs`. */
  runTimeoutMs?: number;
  /**
   * Lines and words of the code to mark (D90): `markers`' notation (`{3,5-7} ins={3} del={2}
   * {"A":6-10} "word" /re/`), or markers. Lines count the reader's code from 1. They follow the
   * reader's edits and leave with their text; a `/regex/` here is the page's own.
   */
  markers?: string | readonly Marker[] | undefined;
  /**
   * Colours each distinct source range that an output part maps to, with its number in the gutter
   * (`--pg-band-1` to `-8`): the editor's lines and the output parts share it (D90).
   */
  bands?: boolean | undefined;
  /**
   * Deleted lines of a `diff` fence (`splitDiff`): not part of the code, shown above the line
   * they stood before (D90).
   */
  removed?: readonly RemovedLine[] | undefined;
  /**
   * When `attach()` makes the editor (the elements pass what the page asks):
   * `eager` at once (default), `visible` when the host is on screen, `idle`
   * when the browser is, `click` on the first pointer or focus in the host.
   * `focus()` and anything that needs the editor load it at once.
   */
  load?: LoadMode;
}

/**
 * The lines of the static code a page shows in the editor's host on the `none` rung (D152), handed
 * to `attach(host, { lines })`: the core makes the `CodeLines` a feature's `lines` part gets from
 * them. One element per line of the reader's code, in order, made again at each drawing.
 */
export interface StaticLines {
  /** The lines' elements now, line 0 first. */
  elements(): readonly HTMLElement[];
  /** Calls `listener` after the lines were drawn again (the code changed). */
  onDraw(listener: () => void): Disposer;
}

export type { VariantOption } from "../../kernel/index.ts";
export type { PlaygroundEventMap, PlaygroundEvents } from "./events.ts";

/**
 * One fixed part, drawn beside the code (D197): its text without the last line break and its
 * colouring.
 */
export interface FixedPart {
  readonly text: string;
  readonly tokens: readonly Token[];
}

/** The fixed parts of the snapshot, by name. */
export interface FixedParts {
  readonly prelude?: FixedPart;
  readonly after?: FixedPart;
}

/**
 * What `update()` changes: every option but those that count once, at a playground's beginning. Those
 * are its package and engine (`language`, `base`, `scope`, `remote`, `variant`), its place among the
 * others (`id`, `cells`, `element`), the page's mark (`autorun`), what its editor is made with (`load`,
 * `editorExtensions`) and the site's features by name (`features`). `code` has a setter of its own.
 * `undefined` takes an option away.
 */
export type PlaygroundUpdate = {
  [K in Exclude<
    keyof PlaygroundOptions,
    | "language"
    | "base"
    | "scope"
    | "remote"
    | "variant"
    | "id"
    | "cells"
    | "element"
    | "autorun"
    | "load"
    | "editorExtensions"
    | "features"
  >]?: PlaygroundOptions[K] | undefined;
};
