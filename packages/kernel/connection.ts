/**
 * A page's connection to a package's engine (docs/plan.md D111, D133): the only way code outside
 * the kernel reaches one. `open()` finds the engine (per base, scope, remote and provenance,
 * D63, D93, D105) and holds it. Page code speaks to the workers by the rows of `METHOD`
 * (`protocol/methods.ts`), with admission (`admit.ts`) inside each path that sends a document or
 * makes a worker evaluate it:
 *
 * - `start(role, why)`: starts the workers of the role (D113): `outputs` for a run or an item's
 *   action, `lsp` for the language server; a package's other workers stay unstarted until asked.
 * - `sync(message, why, context)`: `didOpen`, `didChange`, `didClose` of this connection's document,
 *   with the files beside the code (D179).
 * - `initialize(params, why)`: the start of a session with the workers.
 * - `call`, `tell`, `on`: what the page asks, what it tells, what it serves.
 *
 * `preload(stage, roles)` alone asks no admission: it downloads and starts what the package is, and
 * nothing of any document (D175).
 *
 * A connection of the page's engine refuses a foreign document in each of these paths
 * (`foreign-engine`): foreign code runs in an engine of its own (D109 row 7).
 *
 * `speak(locale)` gives the package's titles in another language (D205, `titles.ts`).
 *
 * The rest is in three groups: `package` (the package index's entry and what the reader downloads),
 * `admission` (the reader's admission of the document, alone) and `remote` (the site's remote and
 * the reader's agreement to send code there). Nothing in a connection is a port, a frame or a
 * window: those stay in closures here.
 */
import type { PreloadStage } from "../data/preload.ts";
import {
  type DocumentContext,
  ErrorCodes,
  fileKey,
  formatIssues,
  type Id,
  type Infer,
  type Manifest,
  MAX_CANVAS_PIXELS,
  MAX_MESSAGE_LENGTH,
  METHOD,
  type Method,
  type PageNotification,
  type PageRequest,
  PlaygroundError,
  ROLES,
  type Role,
  validate,
  type WorkerMethod,
} from "../protocol/index.ts";
import { member, own } from "../protocol/freeze.ts";
import {
  Admission,
  admissionKey,
  admitContext,
  type By,
  contextOf,
  isAutorun,
  isShown,
  type Provenance,
  shownBy,
  type Why,
  type WhyDocument,
} from "./admit.ts";
import { checkBrowser } from "./browser.ts";
import type { PackageEntry } from "./package-index.ts";
import type { Autorun } from "../sandbox/switch.ts";
import type { VariantOption } from "../data/variant.ts";
import { canvasAllowed } from "./switches.ts";
import { checkVariant, chooseRemote, defaultBase } from "./config.ts";
import { nameHost, startReader, turnsTo } from "./reader.ts";
import type { Arriving, Asking, EngineState } from "./engine.ts";
import { type Allowed, allowedBy } from "./engine/requirements.ts";
import { naming } from "./negotiation.ts";
import type { CanvasOver } from "./router.ts";
import type { GivenCanvas } from "../sandbox/switch.ts";
import {
  asRunError,
  asTimeout,
  type Disposer,
  type MethodHandler,
  type Owner,
  RpcError,
  rowOf,
  type Serving,
} from "./engine/rows.ts";
import type { Prepared } from "./engine/handle.ts";
import { autorunGate, type Held, type Language, type Registry, registry } from "./registry.ts";
import { titled } from "./titles.ts";

/** A document's text going to the workers (LSP's text synchronisation). */
export type DocumentSync =
  | {
      method: "textDocument/didOpen";
      params: { textDocument: { uri: string; languageId: string; version: number; text: string } };
    }
  | {
      method: "textDocument/didChange";
      params: {
        textDocument: { uri: string; version: number };
        contentChanges: readonly (
          | { text: string }
          | {
              range: {
                start: { line: number; character: number };
                end: { line: number; character: number };
              };
              text: string;
            }
        )[];
      };
    }
  | { method: "textDocument/didClose"; params: { textDocument: { uri: string } } };

/** The rows of document sync, which `sync()` alone sends. */
const synced: ReadonlyMap<string, Method> = /* @__PURE__ */ new Map(
  [METHOD.didOpen, METHOD.didChange, METHOD.didClose].map((row) => [row.name, row as Method]),
);

export interface OpenOptions {
  /** Where the built directory is (default: `settings().base`). */
  base?: string | URL;
  /** Playgrounds share an engine only within a scope (D63), a remote and a choice of variants. */
  scope?: string;
  /** A remote of `configure({ remotes })` by name, or `"off"` (D93); absent: the site's default remote. */
  remote?: string;
  /**
   * Which of the package's variants may run (D160), in place of what `configure({ variants })` says
   * of the language. Connections share an engine when their choices leave the same ones; those that
   * make none share theirs.
   */
  variant?: VariantOption;
  /**
   * The composed document's provenance (D105, D115): foreign code runs in an engine of its own,
   * at the default sandbox, whatever the page's sandbox lowers.
   */
  trust?: Provenance;
  /** The language the package's titles are in (D205); absent: the manifest's own. */
  locale?: string | undefined;
  /** The document this connection syncs, by the URI the worker sees, or made from the manifest. */
  uri: string | ((manifest: Readonly<Manifest>) => string);
  /**
   * The connection this one replaces for the same document (its provenance moved it to another
   * engine): the reader's consents carry over, as they would within one connection.
   */
  follows?: Connection;
}

/** The package behind a connection: its entry in the package index, and what the reader downloads of it. */
export interface PackageFacts extends Readonly<PackageEntry> {
  /** The manifest with its titles in the language of the connection (`speak`): the one that a page reads. */
  readonly manifest: Manifest;
  /** The variant the reader would get, and its size in bytes with every role's workers. */
  readonly download: Readonly<{ variant: number; runtime: string; bytes: number }>;
  /** What the reader downloads for these roles, a file two workers list counted once (D113); nothing once all of it came ahead of a start (D175). */
  downloadOf(roles: readonly Role[]): Readonly<{ variant: number; runtime: string; bytes: number }>;
}

/** The site's remote as a page may know it: its name in `configure({ remotes })` and its host. */
export type RemoteFacts = Readonly<{ name: string; host: string }>;

/** A page's handle on a package's engine. */
export interface Connection extends Calls, Handshake {
  readonly package: PackageFacts;
  /**
   * Gives `package.manifest` its titles in another language (D205), or again in the same after the
   * site gave titles of its own. Resolves once they are there; of two calls the later one counts.
   */
  speak(locale: string | undefined): Promise<void>;
  /** The reader's admission of this document (D115). `start`, `sync`, `initialize` and `call` ask it themselves. */
  readonly admission: {
    /** A run's admission, alone: refused with `foreign-code`; the reader's press is recorded as consent. */
    admit(why: Why): void;
    /**
     * A check's admission, alone, before the document is told for one (a step, D95): refused with
     * `foreign-code` unless the reader admitted the text, or `why`'s press does now; the press is
     * recorded for a check, never for a run.
     */
    check(why: Why): void;
    /** Whether `by` is the reader's press: a trusted, recent event nothing else used; kept for this document's line. */
    reader(by: By): boolean;
    /** The reader typed in the editor, from `before` to `after`: after their first press on a foreign document the new text carries the admission. */
    carry(before: string, after: string): void;
    /** A change that is not the reader's typing: a foreign document's admission stops following its text. */
    dropCarry(): void;
    /**
     * `by`, for a run that shows what a check has reached (a step's goals): it admits what `by` does, is the site's
     * call else, and goes to the remote also where the reader has agreed to checks alone (D249): of an output that follows
     * the cursor, without what the reader gives a run.
     */
    shows(by: By): By;
  };
  /** The site's remote, and the reader's agreement to send code there (D93, D115). */
  readonly remote: {
    /** The remote this engine may use, if there is one. */
    readonly facts: RemoteFacts | undefined;
    /** The workers that would run there now. */
    readonly workers: readonly string[];
    /**
     * While the page is to ask it once more by itself for a worker it took away (D226): about how many
     * seconds after that.
     */
    readonly again: number | undefined;
    /**
     * Whether its workers for `role` (all of them, without one) sleep: it ended them since nobody used them, and
     * the engine stays `ready` (D240). `waking` while they start again; undefined while one runs. `onDownload` tells.
     */
    resting(role?: Role): "asleep" | "waking" | undefined;
    /**
     * Whether this document may go there now: by the site's `consent: "site"`; or by an agreement
     * below once the reader turned to it (D249), or for the text that a Run took along (`goesWith`).
     * What an autorun sends there is no agreement (D109 row 4, D123): while it runs and after
     * it, this is false, and the reader's press asks as it did before.
     */
    readonly consented: boolean;
    /**
     * Whether what is `consented` is all of this document, as it is and as it will be, with what the reader
     * gives its runs: not the one text that a Run took along. For a page's document no document is
     * composed to answer.
     */
    readonly turned: boolean;
    /**
     * Whether this document may run there without a press of the reader's: the outputs that follow the code, and the site's
     * own `run()`. So it is once it is `turned`, unless the reader has agreed to have the code checked there and to nothing
     * more. Then it waits for their first Run here, and of foreign code for their first Run of the text with its files.
     */
    readonly follows: boolean;
    /** `handler` is called when `follows` becomes true by an act of the reader's. */
    onFollows(handler: () => void): Disposer;
    /**
     * Whether nobody is to be asked any more: the reader agreed for the language, in this playground
     * or another one, or the site did. This document goes there only once the reader turns to it: by
     * a press that runs or checks it (`admission`, `allow`), or in its editor (`wake`). False for
     * foreign code, of which each text is agreed to.
     */
    readonly agreed: boolean;
    /**
     * Whether the reader's Run needs no other yes: they `agreed` to a run, or the site did, and not to checks alone, and
     * have not said no to one in this playground since. Of foreign code: to a run of this text with its files.
     */
    readonly agreedToRun: boolean;
    /**
     * Whether the reader said no to the question in this playground, and nothing covers all of its document since:
     * it is as if they had not agreed, whatever they answer in another one. Never of foreign code, of which each text is asked about.
     */
    readonly declined: boolean;
    /**
     * The reader says no to the question here: only what agrees (`allow`) turns to this document from now on. Where its text
     * may go there already, it is a no to a run: that waits for a yes to a run here, and the checks go on.
     */
    decline(): void;
    /**
     * Whether a button that runs this document is to name the host: the reader ran nothing of it there
     * since it is the page's, or did not agree to this foreign text or run it there. Never with the site's `consent: "site"`.
     */
    readonly namesHost: boolean;
    /**
     * The reader pressed something that agrees to send code there: true (and the agreement kept)
     * only if `by` is their press through a registered element that names the host, connected,
     * visible and showing it when pressed; for a foreign document only through the blocking
     * question's own button, and for that text alone, which an earlier call named (`admission`, `sync`). Once they `agreed`, any press of theirs that is
     * their own (`Admission.pressed`) turns to a page's document, unless they `declined` it here. Nothing else agrees.
     * `check`: they agree to have the document checked there, not run (`follows`, `namesHost`). A run after that needs a yes
     * of its own (`agreedToRun`): any element that names the host takes it, also for the foreign text they agreed to have checked.
     */
    allow(by: By, check?: boolean): boolean;
    /**
     * A run by `by` begins in this playground, and its calls ask `guard`: whether it is the reader's is settled now, by
     * a press of their own (`Admission.pressed`). One that waits long stays theirs, and no later run by the same event is.
     */
    begins(by: By, guard: () => void): void;
    /**
     * `run` takes `document`, this connection's as it is now, along: a cell that it builds on runs before
     * it. That text may then go there, with the files beside it, and no other; and it may be run there by what
     * `run` runs, with what the reader gave its fields, and by nothing else, for as long as `run` may itself run
     * there (`turned`, `agreedToRun`). False, and nothing, unless the reader's own press began `run`, on a page's
     * document of the same engine that may go there itself now. Throws `run`'s own refusal (`remote-consent`) where Run's
     * worker is there and `run` may not run there: this document then does not run for it, whatever right it has by itself.
     * Where that worker is in the browser the text goes to be checked alone: `run` runs nothing there, should the worker
     * move there later.
     */
    goesWith(run: RunBehind, document: WhyDocument): boolean;
    /**
     * Registers an element that names the remote's host: a press through it, connected, visible
     * and with the host in its text, may send without the blocking question; with `question`, it
     * is that question's button, the only agreement a foreign document takes. The function
     * returned unregisters it. Nothing without a remote.
     */
    names(element: Element, options?: { question?: boolean }): Disposer;
  };
  /**
   * Hands a run's worker the canvas it asked for (`METHOD.canvas`, D203), by the `request` it named:
   * once for a run, an `OffscreenCanvas` of at most `MAX_CANVAS_PIXELS` with the port for its last
   * picture; false for anything else, and once the run is over. `over` is told once its worker answered
   * the run or, as `cut`, ended with it. Absent where no program draws on one: `sandbox.canvas` is off,
   * the code or the package is foreign, or the outputs' worker runs on the site's remote. Such a
   * connection serves no row whose answer goes with one, so its host names no feature `canvas`.
   */
  readonly canvas: ((request: Id, given: GivenCanvas, over: CanvasOver) => boolean) | undefined;
  /** This connection's document. */
  readonly uri: string;
  readonly state: EngineState;
  /** Why the engine failed, when its state is `failed`; while it is ready, why the remote refused the workers that run only there. */
  readonly failure: unknown;
  readonly negotiated: Readonly<{ host: readonly string[]; worker: readonly string[] }>;
  /** Whether the engine runs in a registry of its own for foreign code (D105). */
  readonly foreign: boolean;
  /** Which of the page's engines this is, a number: the same for the connections that share one, and no other. */
  readonly engineId: number;
  /** Whose package it is (D109 row 9): `foreign` for a base the site did not name. */
  readonly packageProvenance: "site" | "foreign";
  /** Whether this connection's engine is the one a document of `trust` runs in (else open another, `follows` this). */
  suits(trust: Provenance): boolean;
  onState(handler: (state: EngineState) => void): () => void;
  /** The autorun switch's rules, loaded now; none when the site turned autorun off, or for a foreign package (D109 row 4, D123). The page's `autorun` feature asks for them. */
  autorun(): Promise<Autorun | undefined>;
  /**
   * Starts the workers for a run, an item's action (the `outputs` role) or the language server
   * (the `lsp` role), or the `roles` named; a run is admitted first. Roles started earlier are
   * left running (D113).
   */
  start(
    role: "run" | "action" | "lsp",
    why: Why,
    options?: { roles?: readonly Role[] },
  ): Promise<void>;
  /**
   * Makes the package ready ahead of the reader (D175), for a start of `roles`: `files` downloads
   * its files, `engine` then starts its workers, which wait and are told nothing. No act of the
   * reader and no document is part of it, and to everything else here the engine has not started:
   * its `state` stays as it is, and the first admitted start takes what is there. Refused without
   * a word for a foreign package or document, on the site's remote and with Save-Data; `engine`
   * also where the page's switch lets nothing run unasked, with one warning, and its files still
   * come. `there` says whether the playground that asks is still in the page: another package gets
   * the place of an engine that waits for none. Resolves with what came of it; never rejects.
   */
  preload(stage: PreloadStage, roles: readonly Role[], there: () => boolean): Promise<Prepared>;
  /**
   * The engine's files on their way while it is ready: for a role that joins (D178), or lazy ones,
   * with the roles whose workers wait for one (D189); `state` says it of a first start.
   */
  readonly arriving: Arriving | undefined;
  /**
   * `handler` is called when `package.downloadOf`, `arriving`, `stuck` or `remote.resting` changed though the state did
   * not: files came ahead of a start, for a role that joins, or because a worker asked for one, or the
   * worker was given a document again.
   */
  onDownload(handler: () => void): () => void;
  /**
   * The language did not come out of checking this document (D208, D233): it is not given the text until
   * that changes, or a call with `anew` asks for it.
   */
  readonly stuck: boolean;
  /**
   * The reader came back to this document's editor, or is at it again, by the event `by`: a language server that
   * sleeps on the remote starts again (D240), if the texts it had may still go there. A run and a changed text do it
   * themselves. Once the reader agreed to the remote, and did not say no here since (`remote.declined`), their first own press, key or focus there turns to
   * the document (`turnsTo`, D249), and it goes there from then on: true for that one.
   */
  wake(by?: Event): boolean;
  /**
   * Sends this connection's document to the workers; nothing once the connection is closed.
   * `context` is what goes with the text (D179), told first if it is another than the workers have. It is admitted with the text: a foreign
   * document's `why` names each file (`fileKey`), and a refusal sends neither.
   */
  sync(message: DocumentSync, why: Why, context?: DocumentContext): void;
  /** A value kept for the engine until it stops; `close` ends it then. */
  shared<T>(key: string, make: () => T, close?: (value: T) => void): T;
  /** Forgets what `shared` kept under `key`, if it is still `value`. */
  unshare(key: string, value: unknown): void;
  /**
   * Gives the engine up: it stops once every connection that holds it has given it up, at once
   * if this is the only one. A connection holds it again as soon as it starts it or calls it; `sync`
   * alone does not, so an editor that keeps its text up to date does not undo this.
   */
  release(): void;
  /** Lets go of the engine; the connection does nothing more. */
  close(): void;
}

/** A run that has another document run first (`Connection.remote.goesWith`). */
export interface RunBehind {
  /** The connection of its own document. */
  readonly conn: Connection;
  /**
   * What each call that it makes, or has made, asks before it is sent (`CallOptions.guard`): what tells its calls from
   * others, and whether the reader began it (`Connection.remote.begins`).
   */
  readonly guard: () => void;
}

/** What a call may say beside its parameters. */
export interface CallOptions {
  /** Who asks, about which document: needed by a row that admits a check or a run, unread for another. */
  readonly why?: Why;
  /**
   * Aborting it cancels the request (`$/cancelRequest`); the call rejects with an `AbortError`, a
   * run's at once. A run's worker then has the rest of the limit to end it, or a second at most when
   * the reason is a `PlaygroundError`: then the workers restart (D180).
   */
  readonly signal?: AbortSignal;
  /**
   * How long the worker may take, in ms, before the request is cancelled and the call rejects; by
   * default the row's own limit. For a run it is the limit of each step the worker announces
   * (D57), by default the output's, counted from the run's turn, and workers that do not stop are
   * restarted.
   */
  readonly timeoutMs?: number;
  /**
   * Handlers for what the worker sends about this request. They are there before it is sent and go
   * when it settles; one row twice is a `TypeError`. They come before the handler `on()` set.
   */
  readonly during?: readonly Serving[];
  /**
   * For a run, called before the call settles: how many ms its worker had it, from its turn to its
   * answer (D191). The workers' start, the runs before it and the time it waited for the reader
   * are not in it.
   */
  readonly took?: (ms: number) => void;
  /**
   * Somebody asked for it, so it goes also where the document is `stuck` (D208), and the worker is
   * given the text once more. Else a run is over at once with `timeout`, and any other request with
   * `ContentModified`. A stopped run has less time to end while a run with this waits behind it (D180).
   */
  readonly anew?: boolean;
  /**
   * The caller's own condition of the call: asked before the kernel judges it, at the call and, for a
   * check or a run, in the turn it is sent, each time it is sent (D149). It throws to refuse the call.
   * It admits nothing: admission decides as without it.
   */
  readonly guard?: () => void;
}

/**
 * How page code speaks to the workers: by the rows of `METHOD` (`protocol/methods.ts`), known by
 * identity. Any other object, and a row the types below leave out, is refused with a `TypeError`.
 * So is a call about another document than the connection's own (a row's `document`).
 */
export interface Calls {
  /**
   * Sends a request; resolves with the answer once the row's schema passed it. Where the row says
   * `deferred`, that is a `Deferred`, read through its `validate()` or `read()`. A row that admits a check or
   * a run is admitted here, before anything is sent: without the reader's press or an earlier
   * admission, a foreign document is refused with `foreign-code`. One that admits nothing starts
   * no worker: the row says what it does while none runs (`idle`).
   */
  call<P, R>(row: PageRequest<P, R, "none">, params: NoInfer<P>, options?: CallOptions): Promise<R>;
  call<P, R>(
    row: PageRequest<P, R>,
    params: NoInfer<P>,
    options: CallOptions & { readonly why: Why },
  ): Promise<R>;
  /** Sends a notification; nothing while no worker of its role runs, or once the connection is closed. */
  tell<P>(row: PageNotification<P>, params: NoInfer<P>): void;
  /**
   * Serves a method the workers send, until it is taken back or the connection closes. One handler
   * per row: a second is a `TypeError`.
   *
   * - A message about a document (a row's `document`) reaches the connection of that document
   *   alone. Of the rest, a notification reaches every connection of the engine, and a request
   *   the first that serves it.
   * - A host feature is named at `initialize` only if a handler serves one of its rows then, so it
   *   is set before the first start. For a row valid `during` a request it answers where the
   *   request brought no handler of its own.
   */
  on<P, R>(row: WorkerMethod<P, R>, handler: NoInfer<MethodHandler<P, R>>): Disposer;
}

/**
 * The start of a session with the workers, a member of a connection beside `Calls`: the one way
 * page code has `initialize` sent.
 */
export interface Handshake {
  /**
   * Admits a check, starts the workers of `roles`, sends every running worker `initialize` with
   * `params`, then `initialized`, and resolves with their answer, merged. The host features in
   * `params` are the ones something serves now, whatever the caller listed.
   */
  initialize(
    params: Readonly<Record<string, unknown>>,
    why: Why,
    options?: InitializeOptions,
  ): Promise<Infer<(typeof METHOD)["initialize"]["result"]>>;
}

export interface InitializeOptions {
  /**
   * The roles whose workers must run, by default the language server's. `["outputs"]` is what a
   * run needs: a language server that did not start is no part of it.
   */
  readonly roles?: readonly Role[];
  /** How long the workers may take to answer, in ms; by default the row's own limit. */
  readonly timeoutMs?: number;
}

/** A row page code may send as a `kind`, itself: any other object is refused, and what only the kernel sends. */
function sendable(row: Method, kind: Method["kind"]): void {
  if (rowOf(row?.name) !== row || row.kind !== kind || row.admits === undefined)
    throw new TypeError(`${String(row?.name)}: not a ${kind} of METHOD that the page sends`);
}

/**
 * Opens a connection to `language`'s engine for one document: finds the package, picks the
 * registry (base, scope, remote, variants, and a registry of its own for foreign code) and holds
 * the engine until `close()`.
 */
export async function open(language: string, given: OpenOptions): Promise<Connection> {
  checkBrowser();
  startReader();
  // Only what the caller gave, read once: a `base`, `scope`, `remote` or `follows` on
  // `Object.prototype` is none.
  const options = own(given);
  const choice = chooseRemote(options.remote);
  if (choice.kind === "unknown")
    throw new PlaygroundError(
      "remote-unknown",
      `remote ${JSON.stringify(choice.name)} is not one of this site's remotes: name one that configure({ remotes }) holds, or "off"`,
    );
  // Read once: the package that is judged here is the one that runs.
  const base = options.base ?? defaultBase();
  const registryOf = (own?: Allowed): Registry =>
    registry(base, options.scope ?? "", choice.kind === "use" ? choice.remote : undefined, own);
  let page = registryOf();
  const variant = options.variant === undefined ? undefined : checkVariant(options.variant);
  const entry = await page.packages.language(language);
  if (variant !== undefined) {
    const said = `the playground's variant ${JSON.stringify(variant)}`;
    page = registryOf(allowedBy(entry.manifest, variant, said));
  }
  // A foreign package, or foreign code, runs in a registry of its own at the default (D115).
  const foreignPackage = entry.provenance === "foreign";
  const foreign = foreignPackage || ownEngine(options.trust);
  const followed = options.follows === undefined ? undefined : lines.get(options.follows);
  const line: Line =
    followed?.page === page
      ? followed
      : {
          page,
          admission: followed?.admission ?? new Admission(),
          foreign: undefined,
          turned: undefined,
          ran: new Set(),
          no: undefined,
          begun: new WeakSet(),
          along: new Set(),
          runs: new WeakMap(),
        };
  // One registry of its own for the foreign code of one line of connections, as for one document.
  if (foreign && !line.foreign) line.foreign = page.foreign({ remote: !foreignPackage });
  // A stranger's text is not what the reader turned to.
  if (foreign) {
    line.turned = undefined;
    line.along.clear();
  }
  const held = await (foreign ? (line.foreign as Registry) : page).hold(language);
  let connection: Connection | undefined;
  try {
    // `configure()` said meanwhile whose package it is: another engine is the right one.
    if (held.language.provenance !== entry.provenance) return await open(language, given);
    const uri = typeof options.uri === "string" ? options.uri : options.uri(entry.manifest);
    // Read before there is a connection, so that a reader never sees a title change to their language.
    const manifest = await titled(held.language, options.locale);
    connection = connect(held, manifest, uri, foreign, foreignPackage, line);
    lines.set(connection, line);
    return connection;
  } finally {
    // Whatever ends this before there is a connection: the engine is held for nobody.
    if (connection === undefined) held.release();
  }
}

/** Connections that follow each other for one document: the reader's consents, and the registry of its foreign code. */
interface Line {
  readonly page: Registry;
  readonly admission: Admission;
  foreign: Registry | undefined;
  /**
   * How far the reader turned to the page's document since they agreed to the site's remote (D249): by a run; by
   * its editor or a press that checks it (`editor`); or so while they had agreed to checks alone, or by such a yes
   * here (`check`). Until the page unloads, the document is a stranger's, or
   * the playground is made anew: its next connection follows none.
   */
  turned: "check" | "editor" | "run" | undefined;
  /** The foreign texts that the reader agreed to run there, by their keys: with the files beside each, and alone. */
  readonly ran: Set<string>;
  /**
   * What the reader's no to a question in this playground still covers: `all` of it (`Connection.remote.declined`), until
   * they agree here; or its runs alone, where the text may go there to be checked, until they agree here to a run.
   */
  no: "all" | "run" | undefined;
  /** The runs that began here by a press of the reader's, by their question (`Connection.remote.begins`). */
  readonly begun: WeakSet<() => void>;
  /** The page's texts that went there with another document's run (`Connection.remote.goesWith`), by their keys. */
  readonly along: Set<string>;
  /** The runs that took one along to be run there, by their question (`RunBehind.guard`), each with its connection. */
  readonly runs: WeakMap<() => void, Connection>;
}

const lines = new WeakMap<Connection, Line>();

/** What refuses a run on the site's remote where the reader has agreed to have the code checked there, and to no more. */
const checkedAlone = (host: string | undefined): PlaygroundError =>
  new PlaygroundError(
    "remote-consent",
    `a run goes to ${host}: the reader has agreed to have this code checked there, and has not run it`,
  );

/** An act that runs a text, as it is judged toward the site's remote. */
interface RunAct {
  readonly why: Why;
  /** The texts it sends beside the document's. */
  readonly sent: readonly string[];
  /** Its question (`RunBehind.guard`). */
  readonly guard: (() => void) | undefined;
  /** It shows what a check reached (`Connection.admission.shows`), and carries nothing else. */
  readonly shows: boolean;
}

/** A number for each engine, by the entry of the registry that holds it (`Connection.engineId`). */
const engineIds = new WeakMap<Language, number>();
let engines = 0;
/** A connection's hold on its engine: `released` once it gave the engine up, until it puts it to work again. */
interface Hold {
  released: boolean;
}
/** The holds of the open connections to each package's engine. */
const holds = new WeakMap<Language, Set<Hold>>();

/**
 * What the reader's agreement to a remote is kept under: for a foreign document its text (`text`,
 * the document's by default) and context alone (D115); for another, nothing, and it holds for the
 * engine.
 */
const consentKey = (d: WhyDocument | undefined, text = d?.text): string | undefined =>
  d?.provenance === "foreign" ? admissionKey(text ?? "", contextOf(d)) : undefined;

/**
 * The text each autorun admission was given at its run's admission (D123): the model weighs the
 * autorun's rules in the same turn, so this is the text they allowed. An autorun sends that text
 * to the site's remote and no other (D109 row 4).
 */
const autorunTexts = new WeakMap<object, string>();

/** Room in a message for what is not its parameters: the method's name and the id. */
const ENVELOPE = 256;

/** Refuses parameters that fit into no message: a worker drops a longer one, and would answer from the text and the files before it. */
function fitsMessage(params: unknown, about: { output?: string } = {}): void {
  if (JSON.stringify([params]).length + ENVELOPE > MAX_MESSAGE_LENGTH)
    throw new PlaygroundError(
      "code-too-long",
      "the code, or the files beside it, are too long to check or run",
      about,
    );
}

/** The keys of a document's files: what admission reads. */
const filesOf = (context: DocumentContext | undefined): string[] =>
  (context?.files ?? []).map(fileKey);

/** Foreign code runs in an engine of its own, at the default sandbox, on every page (D109 row 7, D115). */
const ownEngine = (trust: Provenance | undefined) => trust === "foreign";

function connect(
  held: Held,
  titles: Manifest,
  uri: string,
  foreign: boolean,
  foreignPackage: boolean,
  line: Line,
): Connection {
  const l = held.language;
  const { admission } = line;
  const engineId = engineIds.get(l) ?? ++engines;
  engineIds.set(l, engineId);
  const peers = holds.get(l) ?? new Set<Hold>();
  holds.set(l, peers);
  const hold: Hold = { released: false };
  peers.add(hold);
  /** Stops the engine if every connection that is left gave it up. */
  const endIfGivenUp = () => {
    if (peers.size > 0 && [...peers].every((h) => h.released)) l.engine.close();
  };
  let closed = false;
  /** The roles this connection started (D113); an engine that stops or restarts forgets them. */
  const startedRoles = new Set<Role>();
  /** The roles being started now, each with the start that has it. */
  const starting = new Map<Role, Promise<void>>();
  const offIdle = l.engine.onState((s) => {
    // A restart may come back without a worker that the remote refused (D125).
    if (s.kind === "idle" || s.kind === "restarting") startedRoles.clear();
  });
  /** The last reason given: the remote's consent is asked of this document (D115). */
  let lastWhy: Why | undefined;
  /** Whether this connection told the engine a foreign text it holds (`Language.holds`). */
  let holding = false;
  /** The document as the engine holds it, once this connection told it: what `settle` weighs again. */
  let told: { readonly document: WhyDocument; readonly text: string } | undefined;
  /** Who hears that what follows the code may run there. */
  const onFollows = new Set<() => void>();
  const live = () => {
    if (closed) throw new PlaygroundError("cancelled", "the connection is closed");
  };
  const noted = (why: Why) => {
    live();
    lastWhy = why;
  };
  /**
   * Admits an act of class `cls` on the document, or on `text`: a foreign package's page code never
   * runs by itself, whatever the page side of the autorun switch answers (D109 row 4, D123).
   */
  const admit = (cls: "check" | "run", why: Why, text?: string, foreignText?: boolean): void => {
    allowed(cls, why, text, foreignText);
    // Before the reader agreed to the remote, no act of theirs says that this document may go there.
    if (foreign || !l.agreed || line.no === "all" || !admission.pressed(why.by)) return;
    // A Run in the browser turns to it as a check does.
    if (cls === "check" || !reachesRemote(["outputs"])) turn(turnsAs());
    // One there while they agreed to checks alone needs a yes of its own (`allow`).
    else if (runAgreed()) turn("run");
  };
  const allowed = (cls: "check" | "run", why: Why, text?: string, foreignText?: boolean): void => {
    if (foreignPackage && isAutorun(why.by))
      throw new PlaygroundError(
        "foreign-code",
        "autorun was refused: the package is not one of the site's sources, so its code runs only when the reader presses Run",
      );
    admission.admit(cls, why, text, foreignText);
  };
  /**
   * The page's engine takes no foreign document (D109 row 7, D115): `start`, `sync`, `initialize`
   * and an admitting `call` refuse it before anything is sent. The model opens a connection of its
   * own for it (`trust: "foreign"`, `follows` this one).
   */
  const ownEngineFor = (why: Why): void => {
    if (!foreign && why.document.provenance === "foreign")
      throw new PlaygroundError(
        "foreign-engine",
        'this connection is to the page\'s engine, which runs no foreign code: open one with trust: "foreign" that follows it',
      );
  };
  /** Whose calls and handlers the engine takes these for. */
  const owner: Owner = Object.freeze({ uri });
  /** What this connection serves, taken back when it closes. */
  const serves = new Set<Disposer>();
  let manifest = titles;
  /** The last call of `speak`. */
  let spoken = {};
  const facts: PackageFacts = Object.freeze({
    get manifest() {
      return manifest;
    },
    build: l.build,
    base: l.base,
    grammar: l.grammar,
    grammarSource: l.grammarSource,
    index: l.index,
    root: l.root,
    provenance: l.provenance,
    get download() {
      return Object.freeze({ ...l.engine.download });
    },
    downloadOf: (roles: readonly Role[]) => Object.freeze({ ...l.engine.downloadOf(roles) }),
  });

  /** Whether every text of this document may go to the site's remote. */
  const allGo = (): boolean => l.agrees(line.turned !== undefined);
  /** Whether a Run of the reader's in this page's document needs no other yes: agreed to a run, and no no to one here since. */
  const runAgreed = (): boolean => l.agrees(false) || (l.agreedToRun && line.no === undefined);
  /** Whether a text of this page's document must be weighed by itself before it goes there. */
  const weighs = (): boolean => l.weighs(line.turned !== undefined);

  /**
   * Whether a page's document may go to the remote with `text` as its text: all of it, or that text alone, which
   * an autorun sent (D123) or another document's run took along. `sent`: the texts a run sends beside it, which
   * are made of it.
   */
  const goes = (d: WhyDocument, text = d.text, sent: readonly string[] = []): boolean => {
    if (allGo() || l.remoteAllowed(admissionKey(text, contextOf(d)))) return true;
    return wentAlong(d, text, sent);
  };
  const wentAlong = (d: WhyDocument, text = d.text, sent: readonly string[] = []): boolean =>
    line.along.size > 0 &&
    line.along.has(
      admissionKey(
        text,
        contextOf(d).filter((key) => !sent.includes(key)),
      ),
    );

  /** What may go to the remote changed, or may have: its workers are told the document the engine holds, or that it is closed. */
  const settle = (): void => {
    if (!foreign && told && l.engine.remote)
      l.engine.keepHere(uri, !goes(told.document, told.text));
  };

  /** Does `act`, an act of the reader's, and says so if what follows the code may run there since. */
  const following = (act: () => void): void => {
    const before = remote.follows;
    act();
    if (!before && remote.follows) for (const heard of [...onFollows]) heard();
  };

  /** What the reader's editor, or a press that checks, makes of a document they had not turned to. */
  const turnsAs = (): "check" | "editor" => (runAgreed() ? "editor" : "check");

  /** The reader turned to this document: from now on it goes to the remote. */
  const turn = (as: "check" | "editor" | "run"): void =>
    following(() => {
      if (as === "run" || line.turned === undefined) line.turned = as;
      // A yes to a check says nothing of the runs that they said no to.
      line.no = as === "run" || line.no === undefined ? undefined : "run";
      settle();
    });

  /**
   * Whether `params` of `row` ask for what a check shows at a place, and for nothing more: an output that follows the
   * cursor, with nothing of what the reader gives a run.
   */
  const showsPlace = (row: Method, params: unknown): boolean => {
    if (row !== METHOD.produce) return false;
    const { output, stdin, argv, options, args } = params as Infer<typeof METHOD.produce.params>;
    const decl = l.manifest.outputs.find((o) => o.id === output);
    return (
      decl?.follow === "cursor" &&
      // Of a declared parameter nothing here says whether the page or the reader set it (D255).
      (args === undefined || !decl.params?.length) &&
      stdin === undefined &&
      argv === undefined &&
      options === undefined
    );
  };

  /** Whether a Run of the reader's in the page's document of `remote` may itself run there. */
  const mayRun = ({ turned, agreedToRun }: Connection["remote"]): boolean => turned && agreedToRun;
  /** Whether the run that asks `guard` took this document along, and may still run there itself. */
  const tookAlong = (guard: (() => void) | undefined): boolean => {
    const by = guard && line.runs.get(guard);
    return by !== undefined && mayRun(by.remote);
  };

  /**
   * Whether `document` may run there by this act, now that its text may go: the reader's Run turned to it (`admit`), and
   * else it waits while they have agreed to checks alone (`Connection.remote.follows`). What a step shows goes, an autorun's own
   * text, and what a Run of the reader's runs with its own or again (`begins`).
   */
  const runsThere = (document: WhyDocument, { why, guard, shows }: RunAct): boolean => {
    if (shows || autorunOwn(why)) return true;
    const key = consentKey(document);
    if (key !== undefined) return line.ran.has(key);
    return (
      !l.agreed ||
      remote.follows ||
      tookAlong(guard) ||
      (guard !== undefined && runAgreed() && line.begun.has(guard))
    );
  };

  /**
   * `d` as it is weighed toward the remote with what is sent beside its text: a file it does not
   * name counts too, so the text is not taken for the one that was agreed to without it.
   */
  const withSent = (d: WhyDocument, keys: readonly string[]): WhyDocument => {
    const named = contextOf(d);
    return { ...d, context: [...named, ...keys.filter((key) => !named.includes(key))] };
  };

  /** Whether `why` is an autorun of the site's text its run was admitted with (`autorunTexts`). */
  const autorunOwn = (why: Why): boolean => {
    if (foreignPackage || !isAutorun(why.by)) return false;
    const d = why.document;
    return d.provenance === "site" && autorunTexts.get(why.by) === d.text;
  };

  /** Whether a worker of `roles` runs on the site's remote, now or at the next start. */
  const reachesRemote = (roles: readonly Role[]): boolean => {
    const away = new Set(l.engine.remoteWorkers);
    return l.manifest.workers.some(
      (w) => away.has(w.id) && w.serves.some((r) => roles.includes(r)),
    );
  };

  /**
   * An autorun toward a worker of `roles` on the remote: its own text may go there from now on,
   * and every other page text is weighed (D109 row 4, D123); a text that changed since its
   * admission is refused. What goes with the text (the page's files, D179) goes too, or the text
   * alone. The reader's agreement is not recorded. Gives what takes the keys back, for a start
   * that fails.
   */
  const autorunToRemote = (why: Why, roles: readonly Role[]): Disposer | undefined => {
    if (l.engine.remote === undefined || !isAutorun(why.by) || !reachesRemote(roles))
      return undefined;
    if (!autorunOwn(why))
      throw new PlaygroundError(
        "remote-consent",
        `autorun was refused: only the text it was admitted with goes to ${l.engine.remote.host}`,
      );
    const d = why.document;
    const kept = [contextOf(d), []].map((context) => l.autoran(admissionKey(d.text, context)));
    settle();
    return () => {
      for (const take of kept) take();
      settle();
    };
  };

  const admitting: Connection["admission"] = Object.freeze({
    admit: (why: Why) => {
      noted(why);
      admit("run", why);
      // The run's own admission: the text an autorun may send is the one admitted now.
      if (isAutorun(why.by) && !autorunTexts.has(why.by))
        autorunTexts.set(why.by, why.document.text);
    },
    check: (why: Why) => {
      noted(why);
      admit("check", why);
    },
    reader: (by: By) => admission.reader(by),
    carry: (before: string, after: string) => admission.carry(before, after),
    dropCarry: () => admission.dropCarry(),
    shows: shownBy,
  });

  const remote: Connection["remote"] = Object.freeze({
    get facts() {
      const r = l.engine.remote;
      return r ? Object.freeze({ name: r.name, host: r.host }) : undefined;
    },
    get workers() {
      return Object.freeze([...l.engine.remoteWorkers]);
    },
    get again() {
      return l.engine.remoteAgain;
    },
    resting: (role?: Role) => l.engine.resting(role),
    get consented() {
      const d = lastWhy?.document;
      const key = consentKey(d);
      if (key !== undefined) return l.remoteAllowed(key);
      if (foreign) return l.remoteAllowed();
      // What an autorun sent is no agreement.
      return allGo() || (l.agreed && d !== undefined && wentAlong(d));
    },
    get turned() {
      return foreign ? remote.consented : allGo();
    },
    get follows() {
      if (!foreign) return l.agrees(line.turned === "editor" || line.turned === "run");
      const key = consentKey(lastWhy?.document);
      return key !== undefined && l.remoteAllowed(key) && line.ran.has(key);
    },
    onFollows: (handler: () => void) => {
      onFollows.add(handler);
      return () => void onFollows.delete(handler);
    },
    get agreed() {
      return l.agreed;
    },
    get agreedToRun() {
      return foreign ? remote.follows : runAgreed();
    },
    get declined() {
      return !foreign && line.no === "all" && !allGo();
    },
    decline: () => {
      // Where the text goes already it is a no to the run, and none once a run was agreed to here.
      if (!foreign && !remote.follows) line.no = allGo() ? "run" : "all";
    },
    get namesHost() {
      if (l.engine.remote === undefined || l.agrees(false)) return false;
      return foreign ? !remote.follows : line.turned !== "run";
    },
    allow: (by: By, check = false) => {
      // The agreement holds for the language: a press in another of its playgrounds is no second question.
      if (!foreign && l.agreed && (check || runAgreed()) && line.no !== "all") {
        if (!admission.pressed(by)) return false;
        turn(turnsAs());
        return true;
      }
      const press = admission.press(by);
      const host = l.engine.remote?.host;
      if (!press || host === undefined) return false;
      // Read once: the press agrees to the text it saw, so one older than the text agrees to nothing.
      const d = lastWhy?.document;
      if (d !== undefined && !(d.since < press.stamp)) return false;
      const key = consentKey(d);
      // An engine of foreign code keeps a yes to a foreign text, the page's one to its own: no other is kept.
      if (foreign !== (key !== undefined)) return false;
      if (key !== undefined) {
        // The text is there to be checked: what names the host may run it.
        if (!(l.remoteAllowed(key) ? press.hosts : press.asked).has(host)) return false;
        // What goes with the text (D179) was agreed to with it: the text may go alone too.
        const keys = [key, admissionKey(d?.text ?? "", [])];
        for (const one of keys) l.allowRemote(one);
        if (!check)
          following(() => {
            for (const one of keys) line.ran.add(one);
          });
      } else {
        if (!press.hosts.has(host)) return false;
        l.allowRemote(undefined, check);
        turn(check ? "check" : "run");
      }
      return true;
    },
    begins: (by: By, guard: () => void) => {
      if (!foreign && admission.pressed(by)) line.begun.add(guard);
    },
    goesWith: ({ conn: other, guard }: RunBehind, document: WhyDocument) => {
      if (foreign || !l.agreed || other.foreign || other.engineId !== engineId) return false;
      if (!lines.get(other)?.begun.has(guard) || document.provenance === "foreign") return false;
      // A Run in the browser says nothing of its own text: after a no there, or pressed before the agreement.
      if (!other.remote.turned) return false;
      // One that will be refused there itself takes nothing along, and no cell runs for it.
      const there = reachesRemote(["outputs"]);
      if (there && !mayRun(other.remote)) throw checkedAlone(l.engine.remote?.host);
      // The files beside it go with it; a check of it may come without them.
      for (const context of [contextOf(document), []])
        line.along.add(admissionKey(document.text, context));
      if (there) line.runs.set(guard, other);
      settle();
      return true;
    },
    names: (element: Element, o: { question?: boolean } = {}) => {
      const host = l.engine.remote?.host;
      // Only the caller's own key makes the question's button, never one on `Object.prototype`.
      return host === undefined ? () => {} : nameHost(element, host, own(o).question === true);
    },
  });

  /**
   * Refuses the document `d`, with `text` as its text, toward a worker of `roles` on the site's
   * remote unless it was agreed to: a foreign text by the reader (D115), whose yes to another
   * text on the same engine does not carry it; a page text while one that was allowed by itself
   * alone may go there (D123), or until the reader turned to its playground (D249).
   *
   * `runs`: an act that runs the text (a produce, an item's action). A run carries
   * more than the text (input, arguments, what the reader chose), and what an autorun sent, or a Run took
   * along, is no agreement to that: while a page text is weighed, only the autorun's own reason runs it there, or
   * the Run that took it along, while that may run there itself. Any reason may sync, start, initialize and check
   * such a text. A text that may go there whole still waits for its run while the reader has agreed to checks alone
   * (`runsThere`).
   */
  const toRemote = (
    d: WhyDocument | undefined,
    roles: readonly Role[],
    text = d?.text,
    runs?: RunAct,
  ): void => {
    if (d === undefined) return;
    const key = consentKey(d, text);
    if (key === undefined ? !weighs() : l.remoteAllowed(key)) {
      if (runs === undefined || runsThere(d, runs) || !reachesRemote(roles)) return;
      throw checkedAlone(l.engine.remote?.host);
    }
    if (key === undefined) {
      const run =
        runs === undefined ||
        autorunOwn(runs.why) ||
        (tookAlong(runs.guard) && wentAlong(d, text, runs.sent));
      if (run && goes(d, text, runs?.sent)) return;
    }
    if (reachesRemote(roles))
      throw new PlaygroundError(
        "remote-consent",
        l.agreed
          ? `this text goes to ${l.engine.remote?.host}: the reader has not turned to its playground, by a press that runs it or in its editor`
          : `this text goes to ${l.engine.remote?.host ?? "the site's remote"}: the reader has not agreed for it`,
      );
  };
  /** The roles whose workers a row reaches. */
  const rolesOf = (row: Method): readonly Role[] =>
    row.role === "every" ? ROLES : [row.role === "outputs" ? "outputs" : "lsp"];

  /** Starts the `roles`' workers: a role this connection started and the engine still runs needs no second call; one being started is waited for, not asked for again. */
  const startRoles = async (roles: readonly Role[], initialize?: unknown): Promise<void> => {
    hold.released = false;
    const missing = roles.filter((r) => !(startedRoles.has(r) && l.engine.state.kind === "ready"));
    const fresh = missing.filter((r) => !starting.has(r));
    let mine: Promise<void> | undefined;
    if (fresh.length > 0) {
      let done = () => {};
      let fail = (_: unknown) => {};
      mine = new Promise<void>((resolve, reject) => {
        done = resolve;
        fail = reject;
      });
      // Marked before the engine is asked: its state may change, and a listener start again, at once.
      for (const r of fresh) starting.set(r, mine);
      const settle = () => {
        for (const r of fresh) starting.delete(r);
      };
      l.engine.activate(fresh, initialize === undefined ? {} : { initialize }).then(
        () => {
          for (const r of fresh) startedRoles.add(r);
          settle();
          done();
        },
        (error: unknown) => {
          settle();
          fail(error);
        },
      );
    }
    await Promise.all([
      ...missing.filter((r) => !fresh.includes(r)).map((r) => starting.get(r)),
      mine,
    ]);
  };

  /** The parameters, if they fit the row, speak of this connection's own document, and fit into one message. */
  const checked = <P>(row: Method<P>, params: unknown): P => {
    const read = validate(row.params, params);
    const { output } = (params ?? {}) as { output?: string };
    const about = typeof output === "string" ? { output } : {};
    if (!read.ok)
      throw new PlaygroundError("protocol", `${row.name}: ${formatIssues(read.issues)}`, about);
    fitsMessage(read.value, about);
    if (row.document && row.document(read.value as never) !== uri)
      throw new TypeError(`${row.name}: a connection speaks of its own document, ${uri}`);
    return read.value;
  };

  /** `Connection.canvas`, where it is there. */
  const giveCanvas = (request: Id, { canvas, last }: GivenCanvas, over: CanvasOver): boolean =>
    !closed &&
    typeof OffscreenCanvas === "function" &&
    canvas instanceof OffscreenCanvas &&
    canvas.width * canvas.height <= MAX_CANVAS_PIXELS &&
    last instanceof MessagePort &&
    l.engine.canvas(request, { canvas, last }, over);
  const canvas = () =>
    foreignPackage || foreign || !canvasAllowed() || reachesRemote(["outputs"])
      ? undefined
      : giveCanvas;
  /** Refuses to serve a request whose answer goes with a canvas where none is handed over. */
  const handsOver = (row: Method): void => {
    if (row.hands && !canvas())
      throw new TypeError(`${row.name}: no program has a canvas on this connection`);
  };

  /**
   * The text a run sends to evaluate in place of the document, which an admission covers. The tests
   * that go with it are the page's own.
   */
  const sentText = (sent: unknown): readonly string[] => {
    const text = member(sent, "textDocument", "text");
    return text === undefined ? [] : [String(text)];
  };

  /**
   * Admits a check or a run: the composed text and, of a foreign document, the text the workers
   * hold, for that is what they evaluate. An item's action names no text, so only the held one counts.
   */
  const admitted = (row: Method, why: Why, texts: readonly string[], runs?: RunAct): void => {
    const cls = runs ? "run" : "check";
    admitContext(why, texts);
    const held = heldAs(why);
    if (held === undefined || row !== METHOD.action) admit(cls, why);
    if (held !== undefined) judgeHeld(why, held, rolesOf(row), runs);
  };

  /** The text the workers hold of this document, if it must be judged: a foreign document's, or any on an engine of foreign code. */
  const heldAs = (why: Why): string | undefined =>
    why.document.provenance === "foreign" || foreign ? l.engine.text(uri) : undefined;

  /**
   * Admits the text the workers hold, for that is what they evaluate. On an engine of foreign code
   * a held text other than the call's is judged as foreign, whatever the call's document is: a
   * sync admitted for a check alone does not run under a page document's call (D149), nor on the remote a text
   * that the reader agreed to have checked there.
   */
  const judgeHeld = (
    why: Why,
    held: string,
    roles: readonly Role[],
    runs: RunAct | undefined,
  ): void => {
    const d = why.document;
    // A run evaluates the files they hold too (D179): its document names each, whoever wrote it.
    if (runs) {
      const asForeign: WhyDocument = { ...d, provenance: "foreign", context: contextOf(d) };
      admitContext({ by: why.by, document: asForeign }, filesOf(l.engine.context(uri)));
    }
    if (d.provenance !== "foreign" && held === d.text) return;
    admit(runs ? "run" : "check", why, held, true);
    const document: WhyDocument = { ...d, provenance: "foreign", text: held };
    toRemote(document, roles, held, runs && { ...runs, why: { by: why.by, document } });
  };

  /** The sessions that runs named to a worker on the remote, until the engine stops. */
  const sessionsThere = (): Set<string> => l.shared("sessions", () => new Set<string>());

  /** Whether a message only frees what runs left on the remote: what this document's gave, or a session named there. */
  const frees = (row: Method, params: unknown): boolean => {
    const {
      refs = [],
      sessions = [],
      session,
    } = params as {
      refs?: readonly string[];
      sessions?: readonly string[];
      session?: string;
    };
    if (row === METHOD.reset) return session !== undefined && sessionsThere().has(session);
    return (
      row === METHOD.release &&
      (refs.length === 0 || line.along.size > 0) &&
      sessions.every((name) => sessionsThere().has(name))
    );
  };

  /**
   * Whether a message of `row` that admits nothing stays here: the reader agreed to the remote and has not
   * turned to this document, so nothing of it goes there, no question about it, nor what they do in it (D249). A
   * document that the workers there were told, whole, is asked about as any.
   */
  const quiet = (row: Method, params: unknown): boolean =>
    !foreign &&
    l.agreed &&
    !allGo() &&
    reachesRemote(rolesOf(row)) &&
    !frees(row, params) &&
    (row.kind === "notification" || !l.engine.goes(uri));

  /** `Calls.call`. All of it up to the sending, or up to the workers' start, happens at once. */
  const call = async (
    row: Method,
    params: unknown,
    options: Asking & { why?: Why | undefined; guard?: (() => void) | undefined } = {},
  ): Promise<unknown> => {
    sendable(row, "request");
    live();
    // A reason nobody gave is none, whatever another script put on `Object.prototype`.
    const { why, guard, ...asking } = own(options);
    for (const serving of asking.during ?? []) handsOver(serving.row);
    let given = params;
    if (row.admits !== "none") {
      if (!why) throw new TypeError(`${row.name} needs why: who asks, about which document`);
      ownEngineFor(why);
      noted(why);
      // The workers may start before this is sent: it is what was admitted, whatever becomes of the caller's object.
      given = structuredClone(params);
    }
    const sent = checked(row, given);
    const texts = sentText(sent);
    const runs: RunAct | undefined =
      why && row.admits === "run"
        ? { why, sent: texts, guard, shows: isShown(why.by) && showsPlace(row, sent) }
        : undefined;
    // What a check or a run was judged by may change before it goes, while the workers start or a
    // stopped run ends them: the text and files they hold, the connection, the page's settings. It is judged
    // the same way in the turn it is sent, each time it is sent (D149, D180).
    const judge = () => {
      live();
      guard?.();
      if (why && row.admits !== "none") {
        ownEngineFor(why);
        admitted(row, why, texts, runs);
      }
      if (why) autorunToRemote(why, rolesOf(row));
      const document = why && withSent(why.document, texts);
      toRemote(document, rolesOf(row), document?.text, runs);
      if (row === METHOD.produce && reachesRemote(rolesOf(row))) {
        const { session } = sent as { session?: string };
        if (session !== undefined) sessionsThere().add(session);
      }
    };
    judge();
    // As while no worker of its role runs.
    if (row.admits === "none" && quiet(row, sent)) {
      if (row.idle === "skip") return null;
      throw new RpcError(
        ErrorCodes.ServerNotInitialized,
        `${row.name}: the reader has not turned to this playground, so the site's remote is not asked`,
      );
    }
    hold.released = false;
    try {
      return await l.engine.call(row, sent, {
        ...asking,
        owner,
        ...(row.admits === "none" ? {} : { admit: judge }),
      });
    } catch (error) {
      const { output } = (sent ?? {}) as { output?: string };
      throw row.admits === "run" ? asRunError(error, output) : asTimeout(error, output);
    }
  };

  /**
   * `Calls.tell`. While not every text of this document may go to the site's remote (`Language.weighs`), a
   * notification toward a worker there is dropped: it says what the reader does (the lines in
   * view), and they have agreed to nothing (D123, D158), or not turned to this playground (D249).
   * `playground/release` too: the worker keeps the autorun output's refs until its session ends. After
   * they agree, the next one goes.
   */
  const tell = (row: Method, params: unknown): void => {
    sendable(row, "notification");
    if (row.admits !== "none")
      throw new TypeError(`${row.name} needs an admission: call() takes it`);
    const sent = checked(row, params);
    if (closed) return;
    if (l.agreed ? quiet(row, sent) : weighs() && reachesRemote(rolesOf(row))) return;
    l.engine.tell(row, sent);
  };

  const on = <P, R>(row: WorkerMethod<P, R>, handler: MethodHandler<P, R>): Disposer => {
    live();
    handsOver(row as Method);
    const off = l.engine.serve(row, handler, owner);
    const dispose = () => {
      serves.delete(dispose);
      off();
    };
    serves.add(dispose);
    return dispose;
  };

  const initialize: Handshake["initialize"] = async (params, why, options = {}) => {
    const { roles = ["lsp"], timeoutMs } = own(options);
    ownEngineFor(why);
    noted(why);
    admit("check", why);
    // It tells the workers nothing of a document, and brings those of `roles` alone.
    toRemote(why.document, l.agreed ? roles : ROLES);
    const named = naming(checked(METHOD.initialize, params), l.engine.hostFeatures());
    await startRoles(roles, named);
    return l.engine.initialize(named, timeoutMs);
  };

  const connection: Connection = {
    call: call as Calls["call"],
    tell,
    on,
    initialize,
    package: facts,
    speak: async (locale) => {
      const mine = {};
      spoken = mine;
      const next = await titled(l, locale);
      if (spoken === mine) manifest = next;
    },
    admission: admitting,
    remote,
    get canvas() {
      return canvas();
    },
    uri,
    foreign,
    engineId,
    get state() {
      return l.engine.state;
    },
    get failure() {
      return l.engine.failure;
    },
    get negotiated() {
      const n = l.engine.negotiated;
      return Object.freeze({ host: [...n.host], worker: [...n.worker] });
    },
    packageProvenance: foreignPackage ? "foreign" : "site",
    suits: (trust) => foreignPackage || ownEngine(trust) === foreign,
    onState: (handler) => l.engine.onState(handler),
    // A foreign package's page code gets no autorun gate (D109 row 4).
    autorun: async () => (foreignPackage ? undefined : autorunGate()),
    start: async (role, why, options = {}) => {
      ownEngineFor(why);
      noted(why);
      admit(role === "lsp" ? "check" : "run", why);
      const roles = own(options).roles ?? [role === "lsp" ? "lsp" : "outputs"];
      const kept = autorunToRemote(why, roles);
      toRemote(why.document, roles);
      // A start that fails sent nothing an autorun's key should keep allowed.
      await startRoles(roles).catch((error: unknown) => {
        kept?.();
        throw error;
      });
    },
    preload: async (stage, roles, there) =>
      closed ? { ready: false } : l.engine.preload(stage, roles, there),
    get arriving() {
      return l.engine.arriving;
    },
    onDownload: (handler) => l.engine.onDownload(handler),
    get stuck() {
      return l.engine.stuck(uri);
    },
    wake: (by) => {
      if (closed) return false;
      const turns = !foreign && l.agreed && line.no !== "all" && !allGo() && turnsTo(by);
      if (turns) turn(turnsAs());
      // Whoever is at a document that does not go there needs no worker there.
      if (foreign || !l.agreed || allGo()) l.engine.wake();
      return turns;
    },
    sync: (message, why, given) => {
      // A closed connection's document is gone with it: a late `didClose` has nowhere to go.
      if (closed) return;
      const row = synced.get(message.method);
      if (!row) throw new TypeError(`${String(message.method)} is not document sync`);
      // A `didClose` sends no text: the page's engine may forget a document that became foreign.
      if (row !== METHOD.didClose) ownEngineFor(why);
      noted(why);
      const params = checked(row, message.params);
      // What is judged is what is told, now and at a restart, whatever becomes of the caller's object.
      const context = row === METHOD.didClose ? undefined : structuredClone(given);
      if (context)
        checked(METHOD.documentContext, { ...context, textDocument: message.params.textDocument });
      const files = filesOf(context);
      admitContext(why, files);
      const document = withSent(why.document, files);
      const isForeign = document.provenance === "foreign";
      // A text the engine holds goes to the remote at its next start there: kept under its key.
      const keeps = isForeign || l.engine.remote !== undefined;
      const changes = member(params, "contentChanges");
      const ranged = Array.isArray(changes) && changes.some((change) => member(change, "range"));
      // Admission and the remote's consent judge the text the workers will hold, not the model's.
      l.engine.sync(
        row,
        params,
        row !== METHOD.didClose && (keeps || ranged)
          ? (text) => {
              // A worker may be told the whole text in place of a range, now or as it starts again.
              if (ranged) fitsMessage({ ...Object(params), contentChanges: [{ text }] });
              if (!keeps) return undefined;
              if (isForeign) admit("check", why, text);
              // Until the reader agreed, a page's text beside an autorun's is told to nobody.
              if (isForeign || !l.agreed) toRemote(document, ROLES, text);
              return isForeign || foreign || goes(document, text) ? undefined : "here";
            }
          : undefined,
        context,
      );
      // What of a text the engine holds, kept under its own key: it goes to the remote only once
      // agreed to, by the reader, the site, or an autorun of that text.
      if (!keeps) return;
      const held = row === METHOD.didClose ? undefined : l.engine.text(uri);
      holding = held !== undefined;
      told = held === undefined ? undefined : { document, text: held };
      l.holds(uri, held === undefined ? undefined : admissionKey(held, contextOf(document)));
    },
    shared: (key, make, close) => l.shared(`page:${key}`, make, close),
    unshare: (key, value) => l.unshare(`page:${key}`, value),
    release: () => {
      if (closed) return;
      hold.released = true;
      endIfGivenUp();
    },
    close: () => {
      if (closed) return;
      closed = true;
      for (const off of [...serves]) off();
      offIdle();
      if (holding && l.engine.text(uri) === undefined) l.holds(uri, undefined);
      peers.delete(hold);
      endIfGivenUp();
      held.release();
    },
  };
  return Object.freeze(connection);
}
