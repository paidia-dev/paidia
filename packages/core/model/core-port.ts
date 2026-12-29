/**
 * What a site's feature is not given, for the features of the core's own table (docs/plan.md D137). A
 * feature reaches the model through `FeatureHost` (`./feature.ts`), the same for the framework's
 * features and a site's. A few acts are not on it: a start, a document sync, `initialize`,
 * admission, the remote's consent, `autorun()`, and setting who wrote the code, on which the
 * kernel's admission decides (D105, D115). A built-in feature that needs one gets this port as
 * the second argument of its `install`; only a feature the core declared with `coreFeature()`
 * receives it, and no package entry exports its type.
 *
 * Each member is a named function of the model's own modules; none hands out the connection. A
 * new member is a change of its own, read a second time for security, and has its reason in the list of
 * `docs/architecture.md` ("What a site's feature is not given"), which a test holds equal to this.
 */

import type { PreloadStage } from "../../data/preload.ts";
import type { OutputSnapshot } from "../../data/snapshot.ts";
import type { StatesSource } from "../../data/states.ts";
import type { By, EngineState, GivenCanvas, Prepared, RemoteFacts } from "../../kernel/index.ts";
import type {
  CanvasEvent,
  CanvasParams,
  CanvasView,
  Infer,
  Item,
  METHOD,
  Role,
  ParamValue,
} from "../../protocol/index.ts";
import type { HeldDocument, LspLink } from "../lsp-session.ts";
import type { Opened, OpenedStep } from "../opened.ts";
import type { Provenance } from "../storage.ts";
import type { Disposer, Feature, FeatureHost, StartQuestion } from "./feature.ts";
import type { PlaygroundState, RemoteState, RunOptions, RunResult } from "./types.ts";

/**
 * A start about to happen as a feature of the core's own sees it (`CorePort.hold`): also who asks,
 * the reader's event or the kernel's token as the kernel will judge it. A site's feature gets the
 * kind alone (`FeatureHost.hold`).
 */
export interface CoreStartQuestion extends StartQuestion {
  readonly by: By | "auto";
  /** Whose worker it goes to: `outputs` for a run and for a step, `lsp` for what else checks. */
  readonly role: Role;
}

/** A place that has code to offer when the playground starts: a share link, a stored program (D105). */
export interface StoredSource {
  /** Lower ranks first: a link comes before the store. */
  readonly rank: number;
  /**
   * `force`: the store alone is asked (`openKey`). Without an `input` of its own the fields stay as they are. `opened`
   * is what the program is, whose example has its parts by now (`exampleParts`); `newer`: it is the one that is open, as
   * another tab saved it since.
   */
  lookup(
    names: ReadonlySet<string>,
    force: boolean,
  ): Promise<
    | {
        text: string;
        provenance: Provenance;
        input?: unknown;
        opened: Opened;
        newer?: boolean;
      }
    | undefined
  >;
  /** What it gives is the reader's work, of an earlier visit: a link that comes later leaves it (`loadStored`, `only`). */
  readonly keeps?: true;
  /** What `lookup` gave last is the code now, and its input the fields'. Else the site or the reader was first. */
  taken?(): void;
  /** Asked alone (`loadStored`, `only`), it gave a program that the reader's work here is in the way of. */
  left?(): void;
  /** `CorePort.openKept`, where this source keeps programs. */
  readonly open?: CorePort["openKept"];
}

/** What the features that keep the reader's work, open links and open examples say of it (`CorePort.says`). */
export type WorkState = Pick<
  PlaygroundState,
  "notKept" | "linkFailed" | "linkWaits" | "exampleFailed" | "exampleLoading"
>;

/** The site's remote and the engine as they are now (`RemoteLink.now()`): data, made at each call. */
export interface RemoteNow {
  /** The remote's name in `configure({ remotes })`, and its host. */
  readonly facts: RemoteFacts;
  /** The package's workers that run there, or would at the next start (D125). */
  readonly workers: readonly string[];
  /**
   * Whether the code may go there now: the site's `consent: "site"`, or the reader's agreement, for this text if it is
   * a stranger's (D115), and else once they turned to this playground (D249). What an autorun sent is no agreement (D123).
   */
  readonly consented: boolean;
  /** Whether that is all of it, with what the reader gives its runs: not the one text that a Run took along (D249). */
  readonly turned: boolean;
  /**
   * Whether an output that follows the code, or the site's own `run()`, may run there: `turned`, and not by a yes to a check,
   * after which both wait for the reader's first Run here (D249).
   */
  readonly follows: boolean;
  /** Whether nobody is to be asked any more: the reader agreed, in another playground of the language too, or the site did. Never for foreign code. */
  readonly agreed: boolean;
  /** Whether the reader's Run needs no other yes: they, or the site, agreed to a run, and not to checks alone, with no no to one in this playground since; of a stranger's text, to a run of it. */
  readonly agreedToRun: boolean;
  /** Whether the reader said no to the question in this playground (`RemoteLink.decline`), and has not agreed in it since (D249). */
  readonly declined: boolean;
  /** Whether a button that runs this playground is to name the host: until the reader's first Run in it (D249). */
  readonly namesHost: boolean;
  /** The engine's state. */
  readonly engine: EngineState;
  /** Why the engine failed, or, while it is ready, why the remote refused the workers that run only there. */
  readonly failure: unknown;
  /** While the page is about to ask the remote once more by itself: about how many seconds after the refusal (D226). */
  readonly again: number | undefined;
  /**
   * Whether all its workers sleep, since nobody used them, or are on their way back, or its language server is
   * (D240): the engine is `ready` meanwhile.
   */
  readonly resting: "asleep" | "waking" | undefined;
  /** Whether starting `role` needs a worker there (D125). Never `outputs` of a package that has none: nothing of it runs. */
  reaches(role: Role): boolean;
}

/** What the feature that asks the reader to agree to the site's remote reads and does (`CorePort.remote`). */
export interface RemoteLink {
  /** The remote and the engine now: none before the connection is made, or when its engine has no remote. */
  now(): RemoteNow | undefined;
  /**
   * The reader's press agrees to send the code there: true, and the agreement kept by the
   * kernel, only for a press through an element that names the host (`names`), connected,
   * visible and showing it; for a foreign document only through the question's own button, for
   * that text alone (D115). Nothing else agrees. Once the reader agreed for the language, any press of their own is enough,
   * and turns to this playground (D249): not a click that a label forwards, say. `check`: they agree to a check of the
   * code there alone (`RemoteNow.follows`), and a run needs a yes of its own.
   */
  allow(by: By, check?: boolean): boolean;
  /**
   * The reader said no to the question here: until they agree here, by such a press, this playground's text goes only
   * with one that builds on it, also if they agree in another one and go into this one's editor (D249). Where they agreed
   * here to a check, it is a no to a run, and the checks go on.
   */
  decline(): void;
  /**
   * Registers an element that names the remote's host, with the connection there is now and
   * each later one: a press through it may agree; with `question`, it is the blocking question's
   * button. The function returned takes it away; the model's end takes them all.
   */
  names(element: Element, question: boolean): Disposer;
  /** The `remote` part of the state that the feature gives changed: the snapshot follows. */
  changed(): void;
}

/** The autorun switch's rules for one playground (`CorePort.autorun`), weighing the model's facts (D123). */
export interface AutorunGate {
  /** Whether the rules allow this playground to autorun now, for the facts as they are. */
  permits(): boolean;
  /**
   * Starts the playground once, when it is near the viewport (`near`'s box), the rules allow it
   * and it is its turn: `start` gets the kernel's admission for an autorun and settles when the
   * run ends. The function returned withdraws it.
   */
  enlist(near: Element, start: (by: By) => Promise<unknown>): Disposer;
}

/**
 * One engine's side of the language server for this playground (`ServerClient.connect`, D85,
 * D113, D125): what a session speaks through, never the connection.
 */
export interface ServerEngine {
  /**
   * Requests and the workers' methods; `initialize`, which starts the server's worker; the
   * document's sync, refused (`false`) for a text the kernel's admission holds back (D115). Each
   * goes under this playground's reason, asked about the document as it is then.
   */
  readonly link: LspLink;
  /** The playground's document at the workers, and its language. */
  readonly uri: string;
  readonly languageId: string;
  /**
   * The engine's one session, which its playgrounds share: `make` at the first ask, `close` when
   * the engine stops; one that fails is made again at the next ask. A run on the engine waits
   * for it to be initialized before its own `initialize`.
   */
  shared<T>(make: () => Promise<T>, close: (made: Promise<T>) => void): Promise<T>;
  /** The engine runs without the server: the site's remote refused it at the last start (D125). */
  without(): boolean;
  /** Starts the server's worker on this engine, as the model's own ask, after such a refusal. */
  start(): Promise<void>;
}

/** What the model asks of the feature that holds the language server's session (`CorePort.server`). */
export interface ServerClient {
  /** The engine is ready, a run or `activate()` is about to use it, or the editor was made: the session follows. */
  connect(engine: ServerEngine): Promise<void>;
  /** The engine's connection is gone: a new one makes a new session. */
  dropped(): void;
  /** The editor went below the `full` rung (D114): the session ends, and the server is told the document is closed. */
  lowered(): void;
  /**
   * Tells the server the document before a run; true when the session took it. `again`: also a text
   * it has, for what goes with it changed (D179).
   */
  sync(text: string, again?: boolean): boolean;
  /** Whether the session holds the document open at the worker. */
  open(): boolean;
  /** `activate()` waits for it after `connect`. */
  settled(): Promise<unknown> | undefined;
}

/** What the session's feature reads and says (`CorePort.server`). */
export interface ServerLink {
  /**
   * Whether the model asks for the server now: the `full` rung, a worker that serves it, its
   * start not held back, and no refusal of the site's remote since a run or `activate()` last
   * asked (D113, D125).
   */
  wanted(): boolean;
  /**
   * The page asks the server something, which counts as the reader's turn to the editor (D178): a
   * server that waited for it starts, if the engine runs. Resolves once it is there or did not come.
   */
  asked(): Promise<void>;
  /** What the session says of itself (`state.server`); with `failed`, `error` is why. */
  state(next: "off" | "starting" | "ready" | "failed", error?: unknown): void;
  /** The session takes the document over: what the model told the workers without one, if it did, is the session's from now on. */
  takeHeadless(): HeldDocument | undefined;
  /** Whether the engine now runs foreign code (D105): what its server says is drawn as foreign markup. */
  foreign(): boolean;
}

/** A run that may draw on a canvas (`CorePort.canvas`, D203), as the feature that serves it knows it. */
export interface CanvasRun {
  readonly output: string;
  /** The run's id, as the page sees it (`Run.id`). */
  readonly run: string;
  /** Puts an item among the run's own. */
  show(item: Item): void;
  /**
   * Hands the run's worker the canvas it asked for, as the kernel allows it: once, within its size.
   * `over` is told once the worker answered the run, up to a second after a Stop; `cut`: the worker
   * ended with it.
   */
  hand(canvas: GivenCanvas, over: (cut: boolean) => void): boolean;
  /** Tells the worker what happened to the canvas. */
  tell(events: readonly CanvasEvent[]): void;
  /** Stops this run, as the reader's Stop does. */
  stop(): void;
}

/** What the feature answers a run that may draw. */
export interface CanvasServing {
  /** The program asks for its canvas: how it is shown, once `CanvasRun.hand` gave it. */
  asked(params: CanvasParams, signal: AbortSignal): Promise<CanvasView>;
  /** What the program says of what it draws. */
  said(state: Infer<typeof METHOD.canvasState.params>): void;
  /** The run is over for the page: what the program says from now on is not shown. */
  end(): void;
}

/** The reserved acts a feature of the core's own table may ask for. */
export interface CorePort {
  /**
   * Offers code for the start of the playground, with who wrote it (`share`, `storage`): the
   * code a source gives takes its provenance (D105, D115).
   */
  source(source: StoredSource): () => void;
  /**
   * Looks the sources up again and takes what they hold, unless the site wrote the code or the
   * reader edited it (`force`: the store alone is asked, and what it holds replaces the code
   * whatever happened). True when there was some. A read-only playground takes none (D117).
   * `asked`: the reader's press asked for it, so the page hears the change as theirs. `only`: this source alone
   * is asked, which has another program now that the page is open (D270). It leaves all that the reader has here, also
   * what they gave the fields, chose, or kept on an earlier visit.
   */
  loadStored(force: boolean, asked?: boolean, only?: StoredSource): Promise<boolean>;
  /**
   * Makes `text` the code, as the page's own, without the site having written it: what a storage
   * key starts with when nothing is kept under it. A read-only playground ignores it. `asked` as
   * for `loadStored`; `stdin` is the text's own input, `opened` as a source's.
   */
  fallback(text: string, asked?: boolean, stdin?: string, opened?: Opened): void;
  /**
   * Whether the code as it is came from an edit in the editor that a store keeps: `false` once the site, a
   * collaborator, a Reset or a source has set it since.
   */
  edited(): boolean;
  /**
   * Makes `text`, the page's own, the code because the reader asked for it (`useSolution()`,
   * D172): one undo step in an editor that has undo. Who wrote the document stays as it was: a
   * foreign one stays foreign, and is admitted again before it runs; a text the page knows as a
   * stranger's makes it foreign. The page hears the change as the reader's when `by` is their press
   * (`playground-change`), and a store keeps it only once the reader edits it.
   *
   * Gives what puts the replaced text back, with whose it was, the same way; the feature offers it
   * only until the code changes again. None when the code is not `text` then: a read-only
   * playground, or an extension of the site's that kept it out.
   *
   * `whose`: who wrote `text`, where it is a program that was kept and no text of the page's. The document
   * is theirs then; a text the page knows as a stranger's stays foreign. `opened` as a source's.
   */
  replace(
    text: string,
    by?: By,
    whose?: Provenance,
    opened?: Opened,
  ): ((by?: By) => boolean) | undefined;
  /** What is open (D263): right for the code as it is, in a listener of a change too. */
  opened(): Opened;
  /** Says what the code is, or the text that comes next (`edit`). */
  reopen(opened: Opened): void;
  /**
   * `listener` hears of each text that took the place of the whole code, before the text counts as less foreign, and of
   * each `reopen()`. Of an Undo or Redo that changed what is open it hears once the editor is done, with that `step`.
   */
  onOpened(listener: (step?: OpenedStep) => void): void;
  /** Puts `text` in the place of the code as an edit made for the reader, one step to undo, which keeps `step`. */
  edit(text: string, step: OpenedStep): void;
  /**
   * Opens the package's example `id` as a program of its own, where edits are kept: what the reader left there, else `code`
   * with `stdin` and the parts of `example`. The page hears of it as the reader's change. Whether it is open then; none
   * where nothing is kept.
   */
  openKept(
    id: string,
    code: string,
    its: { stdin?: string | undefined; example?: string | undefined },
  ): Promise<boolean | undefined>;
  /** `listener` hears what each `update()` names, also what was so before: the page says it now. */
  onNamed(listener: (names: ReadonlySet<string>) => void): void;
  /**
   * Adds to the playground's state what `part` gives, asked at each change of it. The function returned says that
   * `part` has something else to say. A playground whose code nobody can edit says none of it.
   */
  says(part: () => WorkState): () => void;
  /**
   * Registers the feature that asks the reader before code goes to the site's remote (D93,
   * D115, D125), with the `remote` part of the playground's state it gives for the remote as it
   * is now (asked at each change of the state). The model starts no worker there without one.
   * One per model: a second is a `TypeError`.
   */
  remote(state: (now: RemoteNow | undefined) => RemoteState | undefined): RemoteLink;
  /**
   * The autorun switch's rules (D123), loaded now, for this playground and the text the page's
   * markup gave it; none when the site turned autorun off. Rejects as the model's `ready` does.
   * The facts they weigh are the model's: the code, who wrote each part of the composed document
   * (a part that does not say is `foreign`).
   */
  autorun(original: string): Promise<AutorunGate | undefined>;
  /**
   * Registers the feature that holds the language server's session (D85, D113): `initialize`, a
   * start of the server's worker and the document's sync reach it through the engine it is given,
   * under this playground's reason and the kernel's admission. One per model: a second is a
   * `TypeError`.
   */
  server(client: ServerClient): ServerLink;
  /**
   * Tells the workers the document before a row that admits `check` (`playground/step`, D95), as
   * a run does: the host's `initialize` answered, then the composed text, through the language
   * server's session where it holds the document, else opened or changed by the model. A foreign
   * text is admitted for a check under `by` first (the reader's press, as the kernel judges it),
   * so that the sync passes; refused, it rejects with `foreign-code` and sends nothing. A text the
   * site's remote may not have yet stays unsent. Nothing while no engine is ready.
   */
  sync(by: By): Promise<void>;
  /**
   * The states a build published for this playground (`Model.publish`, D199) and the code the page
   * gave it, which they are true of; none if it has none.
   */
  published(): { source: StatesSource; code: string } | undefined;
  /**
   * Shows the outputs as they stand at a step of the published states, as `seed()` shows a result. It is
   * none of the page's code as a whole, so a Reset does not bring it back (D229).
   */
  seedAt(snapshots: readonly OutputSnapshot[]): void;
  /**
   * Says that what `output` is sent beside the text changed, as an option that the reader chose did. If it follows the
   * code, its result is stale then, and a live one is produced again. `reset`: it is the page's again, and so
   * is a result that the page gave.
   */
  renew(output: string, reset?: boolean): void;
  /**
   * What the reader set of each output's parameters (D255), asked when a run starts and when a result's age is weighed;
   * `chosen`: of its options, for a language server that reads them (D265).
   */
  params(
    given: (output: string) => Readonly<Record<string, ParamValue>> | undefined,
    chosen: (output: string) => Readonly<Record<string, string>> | undefined,
  ): Disposer;
  /** Makes `change`, after which `params` answers otherwise: a result of the old answers is stale, as after an edit. */
  changeParams(change: () => void): void;
  /**
   * Whether an output's last run was this playground's own, of the text as it is, whatever the output
   * shows: an earlier run's result stays until the last one has its own (D229). What produces an output
   * again by itself asks this; `isCurrent()` asks it of what is shown.
   */
  ran(output: string): boolean;
  /**
   * Which engine the playground is on, a number (`Connection.engineId`): two that share one have
   * the same, whatever scope, remote or choice of variants keeps others apart. None before its
   * package is loaded.
   */
  engineId(): number | undefined;
  /**
   * Whether this playground's text may go where a worker that serves `role`, or any of its package's, runs: always in the browser;
   * on the site's remote once it is agreed to and, for the page's code, the reader turned to the playground or
   * a Run took this text along (D249). Of the page's code no document is composed to say so: a feature may ask while one is.
   */
  mayGo(role?: Role): boolean;
  /**
   * Whether all of this playground may go where Run's worker runs, with a run of it: as `mayGo`, but not for a text that a
   * Run took along, which is run there by that Run alone, nor while the reader has agreed to checks alone (D249).
   */
  turned(): boolean;
  /**
   * The call `by`, the site's by default, for a run that shows what a check by it has reached, as a step shows the goals at
   * its place: it is no Run of the reader's, and goes to the site's remote also where they agreed to checks alone (D249), if the
   * output follows the cursor; what the reader gave its fields stays here until their first Run.
   */
  shows(by?: By): By;
  /**
   * `model.preload` with what came of it: `again` settles when it is worth asking again (D175). The
   * page's queue of playgrounds to make ready asks for it.
   */
  prepare(stage: PreloadStage): Promise<Prepared>;
  /**
   * Follows the playground from engine to engine, as its code's provenance moves it: `leave` runs
   * while the connection to the engine it goes from is still open, so a message still reaches that
   * worker; `arrive` runs once a connection is the model's (now, if it has one), the first too.
   */
  onMove(leave: () => void, arrive: () => void): Disposer;
  /** The site's remote ended the outputs' worker, since nobody used it, and the engine stays `ready` (D240): what it remembered is gone. */
  onSlept(handler: () => void): Disposer;
  /**
   * `FeatureHost.hold` with who asks: the remote's consent records the reader's press it was given
   * (`RemoteLink.allow`), and autorun weighs again only the run it started (D115, D123). `true`
   * holds the start back; admission still decides.
   */
  hold(question: (start: CoreStartQuestion) => boolean): Disposer;
  /**
   * `FeatureHost.run.beforeRun` with a question for a hook that itself runs something first, as the
   * session runs the cells a playground builds on: `check()` throws once the run is not to be, since its
   * press was for another program than the one that is there by then (D230). The hook asks it before
   * each thing it runs, and hands it to what it runs (`runFor`). The press stays with the model. `signal` is the run's:
   * its Stop, its time limit and a later run end the wait for the hook, and with it what the hook hands the signal to.
   */
  beforeRun(
    hook: (
      kind: "reader" | "site" | "auto",
      check: () => void,
      signal: AbortSignal,
    ) => void | Promise<void>,
  ): Disposer;
  /**
   * `model.run(outputs)` by `by`, the site's call by default, for a run of another playground that waits for it, as a
   * cell runs before the one that builds on it: `check` is the question of that run (`beforeRun`) or of `asks`, and this run asks it
   * wherever that one asks: as it begins, before each thing it runs first itself, and with the kernel's judging,
   * the last time in the turn it is sent. A run that it refuses leaves the output as it was and rejects with
   * what `check` threw. It can only hold the run back: admission decides as for `model.run()`.
   */
  runFor(
    outputs: readonly string[],
    check: () => void,
    options?: Pick<RunOptions, "by" | "signal">,
  ): Promise<RunResult>;
  /**
   * What the playground is built on has changed and has its result: an output that `live` names, and that the reader ran
   * here before, runs again after a pause, as after the reader's typing (D193, D262). Never a stranger's text.
   */
  follow(): void;
  /**
   * The question for a later `runFor` of this playground, whose run is `by`'s: what it builds on goes along as with a Run
   * of the reader's in it (D249), however long the runs before it take.
   */
  asks(by: By): () => void;
  /**
   * Takes the press `by`, which was here, for a Run of this playground that comes later, once others have run.
   * True: it is held back, and the reader is asked; the question's button does `again` with their press.
   */
  held(by: By, again: (by: Event) => Promise<unknown>): boolean;
  /**
   * `model.activate()` for what goes to the worker of `role` next, as a step does. False: the press is held back and
   * the reader asked for the site's remote, where that worker is; the question's button does `again`.
   */
  activateFor(role: Role, by: By, again: (by: Event) => Promise<unknown>): Promise<boolean>;
  /**
   * Serves the canvas of each run whose connection hands one over (D203): never foreign code's, none on a
   * remote, none while `sandbox.canvas` is off. While it is registered the host names `canvas` at
   * `initialize`. One per model: a second is a `TypeError`.
   */
  canvas(serve: (run: CanvasRun) => CanvasServing): void;
}

/**
 * The definition of a feature of the core's own table: its `install` gets the port too, which a
 * site's feature never does. It is typed only here and in `hosts.ts`; `coreFeature()` gives it
 * out as a `Feature<Api>`, so that no type a package exports reaches the port.
 */
export interface CoreFeature<Api = unknown> {
  /** Built-in names have no dot. */
  readonly name: string;
  /** Installed first, in order. */
  readonly needs?: readonly Feature[];
  install(host: FeatureHost, core: CorePort): Api;
}

/**
 * The features the core made, by identity. Nothing a page can reach adds to it: no property or
 * symbol of a feature makes it the core's, and a copy of one is not one.
 */
const CORE = new WeakSet<object>();

/**
 * Declares a feature of the core's own: frozen, and known to `use()`, which hands it the port.
 * It is typed as a feature of a site: the port is the model's to give, never a caller's.
 */
export function coreFeature<Api>(feature: CoreFeature<Api>): Feature<Api> {
  CORE.add(Object.freeze(feature));
  return feature as Feature<Api>;
}

/** Whether `feature` is one the core made with `coreFeature()`. */
export function isCoreFeature(feature: object): boolean {
  return CORE.has(feature);
}
