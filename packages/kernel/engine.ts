/**
 * One language's engine on a page (docs/plan.md D5, D8; docs/protocol.md §3–§4):
 * shared by every playground of that language.
 *
 * - **Connection.** `call`, `tell`, `sync`, `serve` and `initialize` are what a page's
 *   connection says to the workers, by the protocol's rows, over one `Peer` (D133). The
 *   engine keeps what `initialize` named and every open document's text, so that it can
 *   restart the workers and replay both. `channel` is the same for a client of strings, under
 *   Node and in the tests' harness.
 *
 * The class is the public object (D133). Its jobs are modules of functions over one record of the
 * engine's state (`engine/parts.ts`), each taking it first, as `me`. No other file imports them, except
 * that the remote's launcher imports two (below):
 *
 * - `engine/again.ts`: when the page asks a remote that refused once more;
 * - `engine/alive.ts`: whether the frame still lives;
 * - `engine/asleep.ts`: a remote's workers that sleep while nobody uses them;
 * - `engine/documents.ts`: the text of the open documents and its context, for a restart to replay;
 * - `engine/files.ts`: the variant in use, and its files;
 * - `engine/generation.ts`: the workers that run together, until a restart or `close()`;
 * - `engine/judge.ts`: what a start detects of the variants' requirements;
 * - `engine/placement.ts`: which variant, which workers run on the site's remote, and what Run
 *   downloads;
 * - `engine/runs.ts`: a request under its limit, and the watchdog;
 * - `engine/stuck.ts`: a text that the worker does not come out of, held back;
 * - `engine/workers.ts`: the workers started by role, joined, restarted and stopped.
 *
 * `again.ts` and `asleep.ts` come with the remote's launcher (`WorkersState.atRemote`), so a page with no
 * remote never has them.
 */

import type { Fallback, SkippedVariant } from "../data/snapshot.ts";
import { own } from "../protocol/freeze.ts";
import {
  type ActionParams,
  type DocumentContext,
  ErrorCodes,
  failure,
  formatIssues,
  hostNegotiation,
  type Id,
  type Infer,
  type Item,
  isNotification,
  isRequest,
  type Manifest,
  METHOD,
  type Method,
  PlaygroundError,
  type Policy,
  type ProduceParams,
  type ProduceResult,
  parseMessage,
  produceParams,
  ROLES,
  type Role,
  validate,
} from "../protocol/index.ts";
import type { Channel } from "./channel.ts";
import type { SourceFetch } from "./config.ts";
import type { Ahead } from "./engine/ahead.ts";
import { DocumentsState, type Judge, trackDocument } from "./engine/documents.ts";
import { FilesState } from "./engine/files.ts";
import { PlacementState } from "./engine/judge.ts";
import { type EngineParts, setState } from "./engine/parts.ts";
import {
  downloadOf,
  firstPlacement,
  knownUnmet,
  missingHere,
  placementOf,
  remoteWorkers,
} from "./engine/placement.ts";
import {
  type Allowed,
  type Isolation,
  requirementFacts,
  type RequirementRows,
} from "./engine/requirements.ts";
import { callWorkers, RunsState, runRequest, watchRequest } from "./engine/runs.ts";
import {
  activateRoles,
  closeEngine,
  initializeWorkers,
  NOT_RUNNING,
  restartEngine,
  serves,
  WorkersState,
} from "./engine/workers.ts";
import { heldBack, keepHere, staysHere, tellDocument } from "./engine/stuck.ts";
import {
  type Disposer,
  type MethodHandler,
  type Owner,
  rowOf,
  type Serving,
  serve,
} from "./engine/rows.ts";
import { Peer, type Sending } from "./peer.ts";
import type { CanvasOver } from "./router.ts";
import type { GivenCanvas } from "../sandbox/switch.ts";
import type { Launcher } from "./sandbox.ts";

export type EngineState =
  | { kind: "idle" }
  | { kind: "loading"; loaded: number; total: number }
  /** The files are here; the workers start. */
  | {
      kind: "starting";
      /** This start's place in the line on a remote with no room: 1 is the next one in. */
      queued?: number;
    }
  /**
   * `variant` runs (an index into each worker's `variants`); `skipped`, present when a better one
   * was passed over, says each and why (D160).
   */
  | {
      kind: "ready";
      variant: number;
      fallbackInfo?: Fallback;
      skipped?: readonly SkippedVariant[];
    }
  | { kind: "restarting"; reason: string }
  | { kind: "failed"; reason: string };

/**
 * The site's remote as an engine sees it (D93): what placement needs, and nothing of its URL
 * beyond a host to name in messages.
 */
export interface EngineRemote {
  /** Its name in `configure({ remotes })`. */
  name: string;
  /** The remote's host, for messages. */
  host: string;
  /** `local` (default): the remote where no browser variant fits; `remote`: first. */
  prefer: "local" | "remote";
  /** The roles the remote serves (D125); absent: all of them. */
  roles?: readonly Role[] | undefined;
  /** The launcher of this package's workers on the remote, made on first use. */
  launcher(): Promise<Launcher>;
  /** Whether code may go to the remote now: the reader consented, or the site said it does for them. */
  allowed(): boolean;
}

export interface EngineOptions {
  manifest: Manifest;
  /** The package's directory: file paths are relative to it. */
  base: URL;
  /**
   * The directory of stored files (`blobs/` of a built directory, D68): a
   * file is fetched as `blobName(hash, path)` there. Without it, from `base`.
   */
  blobs?: URL | undefined;
  /**
   * Opens a sandbox for a policy (`openFrame` with that policy's frame document); with `isolated`,
   * one whose workers share memory (D160), or rejects.
   */
  launch(policy: Policy, isolated: boolean): Promise<Launcher>;
  /** Gives the package's files (default: the page's `fetch`). */
  fetch?: SourceFetch;
  /** Which of these probes fail here (default: `missingProbes`). */
  missing?: (probes: readonly string[]) => readonly string[];
  /** The engine runs foreign code (D105): what a requirement is judged on (D160). */
  foreign?: boolean;
  /** Its programs may reach outside the frame (`sandbox.network`): no run is sent twice (D180). */
  network?: boolean;
  /** How this engine gets an isolated frame (D160); absent: it gets none. */
  isolation?: Isolation | undefined;
  /** Which of the package's variants may run (D160); absent: all of them. */
  variants?: Allowed | undefined;
  /**
   * How each requirement is judged where these workers run (D160); default: in the frames a page
   * opens (`REQUIREMENT_ROWS`). The Node entry's launcher starts worker threads, which share
   * memory: `NODE_REQUIREMENTS`.
   */
  requirements?: RequirementRows;
  /**
   * Runs this variant (an index into each worker's `variants`) and no other: the variant is not
   * chosen by probes or requirements (they still place a worker on a remote, `firstPlacement`),
   * and a first start that fails is no fallback. For a check under Node.js (D155), never a page.
   */
  variant?: number;
  /** What the page fetched of the package before this engine was made (D175): its first start takes it. */
  ahead?: Ahead | undefined;
  /** How long the workers may leave an editor request unanswered before a restart (60 s). */
  languageTimeoutMs?: number;
  /** The remote this engine's playgrounds use, if any (D93). */
  remote?: EngineRemote;
}

/** Files on their way, as stored bytes: what came, of what was asked for. */
export interface Arriving {
  readonly loaded: number;
  readonly total: number;
  /** The roles whose workers wait for a lazy file of theirs (D189); absent while none does. */
  readonly waiting?: readonly Role[];
}

/** What a caller may say about one request's limits. */
export interface RunLimits {
  /** The limit per request or per announced step, in ms (default: the output's own). */
  timeoutMs?: number;
  /** A step the worker announces begins. */
  onStep?: (step: string) => void;
}

/** What a connection says beside a call's parameters. */
export type Asking = Pick<Sending, "signal" | "timeoutMs" | "during" | "took" | "owner"> & {
  /**
   * Judges a check or a run in the turn it is sent, each time it is sent; it throws to refuse. What
   * the workers evaluate, and whose it is, may change between the call and the workers' start or
   * restart, so the admission at the call is not enough (D149, D180).
   */
  readonly admit?: (() => void) | undefined;
  /**
   * Somebody asked for it: a document that was held back from the worker is given to it again (D208), and a
   * stopped run that it waits behind has less time to end (D180).
   */
  readonly anew?: boolean | undefined;
};

/** The handlers of a run, for what its worker sends meanwhile. */
export const heard = (
  onItems: (items: Item[]) => void = () => {},
  onStep: (step: string) => void = () => {},
): Serving[] => [
  serve(METHOD.items, ({ items }) => onItems(items)),
  serve(METHOD.progress, ({ step }) => onStep(step)),
];

/** How many reasons the console says for one worker whose messages are dropped (`Engine.onMalformed`). */
export const MALFORMED_WARNINGS = 10;

export class Engine {
  readonly #m: EngineParts;
  readonly manifest: Manifest;

  /** What the kernel itself says to the workers and hears from them; it outlives a restart. */
  readonly #peer = new Peer({
    send: (message) => this.#m.workers.generation.router?.post(message),
    negotiated: () => this.negotiated,
    malformed: (reason, from) => this.onMalformed(reason, from?.id),
  });

  /** The reasons said in the console, by worker (`#warn`). */
  readonly #warned = new Map<string, Set<string>>();

  /**
   * Told each reason the engine could not use something a worker said, with the worker's id when
   * one worker said it. By default each reason is said once in the console, per worker (`#warn`);
   * a caller that sets this (a test, a checker) gets every reason instead.
   */
  onMalformed: (reason: string, worker?: string) => void = (reason, worker) =>
    this.#warn(reason, worker);

  constructor(given: EngineOptions) {
    // Only what the caller gave: an option on `Object.prototype` (a `remote`, a `fetch`) is none.
    const options = own(given);
    this.manifest = options.manifest;
    const me: EngineParts = {
      engine: this,
      options,
      peer: this.#peer,
      state: { kind: "idle" },
      stateListeners: new Set(),
      failure: undefined,
      files: new FilesState(),
      placement: new PlacementState(),
      workers: new WorkersState(),
      documents: new DocumentsState(),
      runs: new RunsState(),
    };
    this.#m = me;
    me.placement.unmet = knownUnmet(requirementFacts(options), options.requirements);
    const first = firstPlacement(
      options.manifest,
      options.remote,
      options.missing ?? missingHere,
      me.placement.unmet,
    );
    me.placement.away = first.away;
    me.files.ahead = options.ahead;
    me.files.variant = options.variant ?? first.variant;
    if (options.variant === undefined) {
      me.placement.none = first.choice.index === undefined;
      me.files.fallbackInfo = first.fallbackInfo;
      me.files.skipped = [...first.choice.skipped];
    }
  }

  get state(): EngineState {
    return this.#m.state;
  }

  /**
   * What the two sides named at `initialize` (D84): the host's features and
   * locale as the page sent them, the worker's features from its answer. Empty
   * until the page's client has initialised; an old worker names none.
   */
  get negotiated(): { host: readonly string[]; worker: readonly string[]; locale?: string } {
    const { features, locale } = hostNegotiation(this.#m.workers.initialize);
    return {
      host: features,
      worker: this.#m.workers.workerFeatures,
      ...(locale ? { locale } : {}),
    };
  }

  onState(handler: (state: EngineState) => void): () => void {
    this.#m.stateListeners.add(handler);
    return () => this.#m.stateListeners.delete(handler);
  }

  /** The ids of the workers that run on the remote now, or would at the next start. */
  get remoteWorkers(): string[] {
    return remoteWorkers(this.manifest, this.#m.placement.away);
  }

  /** The remote this engine may use, if the site named one for it. */
  get remote(): { name: string; host: string } | undefined {
    const remote = this.#m.options.remote;
    return remote ? { name: remote.name, host: remote.host } : undefined;
  }

  /** A worker waits on the remote for room, at this place in the line (D93). */
  noteQueued(place: number): void {
    if (this.#m.state.kind === "starting" || this.#m.state.kind === "restarting")
      setState(this.#m, { kind: "starting", queued: place });
  }

  /** The variant the reader would get, and its download in bytes (compressed) for every role. */
  get download(): { variant: number; runtime: string; bytes: number } {
    return this.downloadOf(ROLES);
  }

  /**
   * What the reader downloads for `roles` (D113): the workers that run here only, each file
   * counted once. Run's label says the `outputs` role's, or both when the editor has a server.
   */
  downloadOf(roles: readonly Role[]): { variant: number; runtime: string; bytes: number } {
    const { files, placement } = this.#m;
    const none = placement.detected ? files.noVariant !== undefined : placement.none;
    return downloadOf(
      this.manifest,
      none ? undefined : files.variant,
      placementOf(this.manifest, placement.away),
      roles,
      files.ahead,
    );
  }

  /** The files on their way; none while none is. */
  get arriving(): Arriving | undefined {
    const { arriving, progress } = this.#m.files;
    if (arriving.size === 0) return undefined;
    const waiting = ROLES.filter((role) => this.#peer.waits(role));
    return { ...progress, ...(waiting.length > 0 ? { waiting } : {}) };
  }

  /**
   * `handler` is called when `arriving`, `stuck` or `resting` changed though the state did not: a role joins a
   * ready engine, a worker asked for a lazy file (D189), or a worker is given a document again (D208).
   */
  onArriving(handler: () => void): () => void {
    this.#m.files.listeners.add(handler);
    return () => this.#m.files.listeners.delete(handler);
  }

  /**
   * Why the engine failed, as the error it threw; while it is ready, why the remote refused the
   * workers that run only there.
   */
  get failure(): unknown {
    if (this.#m.state.kind === "failed") return this.#m.failure;
    return this.#m.placement.refusals.values().next().value;
  }

  /** While the page is to ask the remote once more by itself (D226): about how many seconds after the refusal. */
  get remoteAgain(): number | undefined {
    return this.#m.workers.again.seconds;
  }

  /**
   * Whether the remote's workers for `role` (for any, without one) sleep since nobody used them, or are on
   * their way back (D240); undefined while one runs. The state stays `ready`; `onArriving` tells.
   */
  resting(role?: Role): "asleep" | "waking" | undefined {
    return this.#m.workers.atRemote?.resting(this.#m, role);
  }

  /** The reader is back at a text: the worker that checks it starts again if it sleeps (D240). */
  wake(): void {
    this.#m.workers.atRemote?.wake(this.#m);
  }

  /**
   * Downloads and starts the workers `roles` need (all roles by default); safe to call again (it
   * shares a call under way), and after a restart that failed the way to try again. A role that
   * starts after another joins the running workers and leaves the state as it is; the first start
   * moves it through `loading` and `starting`.
   * `initialize` is the `initialize` params a late worker is initialized with, in place of the
   * ones the page sent first (the language-server session's own, D113).
   */
  activate(roles: readonly Role[] = ROLES, options: { initialize?: unknown } = {}): Promise<void> {
    const { activations } = this.#m.workers;
    const key = [...new Set(roles)].sort().join();
    let activation = activations.get(key);
    if (!activation) {
      activation = activateRoles(this.#m, roles, options.initialize).finally(() => {
        // After a `close()` a newer one may have the key.
        if (activations.get(key) === activation) activations.delete(key);
      });
      activations.set(key, activation);
    }
    return activation;
  }

  /**
   * The same workers for a client of strings: the harness's, and a check's under Node. A page's
   * connection goes through `call`, `tell` and `serve`.
   */
  readonly channel: Channel = {
    send: (text) => {
      const message = parseMessage(text);
      if (message instanceof Error) return;
      if (isRequest(message)) {
        const row = rowOf(message.method);
        if (row === METHOD.initialize) {
          this.#m.workers.initialize = message.params;
          this.#m.workers.initializeId = message.id;
          this.#m.workers.initializeTimeoutMs = undefined;
          this.#m.workers.workerFeatures = [];
        }
        // Answered here, so it neither waits nor is watched; a restart's replay comes first (D147).
        const { router, replaying } = this.#m.workers.generation;
        const refused = replaying
          ? failure(message.id, ErrorCodes.ContentModified, "the workers restart")
          : router
            ? undefined
            : failure(message.id, NOT_RUNNING, "not activated");
        if (refused) return this.#m.workers.listeners.emit(JSON.stringify(refused));
        this.#m.runs.pending.add(message.id);
        if (row?.role !== "every") watchRequest(this.#m, message.id, message.method);
      } else if (isNotification(message)) {
        const row = rowOf(message.method);
        if (row?.role === "every" && row.document)
          return tellDocument(this.#m, row as Method, message.params);
        if (this.#m.workers.generation.replaying) return;
      }
      this.#m.workers.generation.router?.post(message);
    },
    subscribe: (h) => this.#m.workers.listeners.add(h),
    unsubscribe: (h) => this.#m.workers.listeners.delete(h),
  };

  /**
   * Tells every worker about a document's text and keeps the text, for a restart to open the
   * document with. `admit` judges the text they will hold before anything changes. `context` goes with the
   * text (D179): the workers that name the feature hear it first, if it is another than they have.
   */
  sync<P>(row: Method<P>, params: P, admit?: Judge, context?: DocumentContext): void {
    tellDocument(this.#m, row as Method, params, admit, context);
  }

  /**
   * Keeps a document's text, with what goes with it (D179), and tells no worker: what the page kept
   * before it had an engine, also where the workers run already, which have had no `initialize` yet
   * (D175).
   */
  keep(
    opened: Infer<typeof METHOD.didOpen.params>,
    context: DocumentContext | undefined,
    here = false,
  ): void {
    const row = METHOD.didOpen as Method;
    const judge = () => (here ? "here" : undefined);
    trackDocument(this.#m.documents, this.manifest, row, opened, judge, context);
  }

  /** Whether a document's text stays in the browser from now on, or may go to the site's remote too (D249). */
  keepHere(uri: string, here: boolean): void {
    keepHere(this.#m, uri, here);
  }

  /** Whether the workers may be told it on the site's remote too: false also for a document that nobody told. */
  goes(uri: string): boolean {
    return this.#m.documents.open.get(uri)?.here === false;
  }

  /** The open documents' current text, as the workers last heard it. */
  text(uri: string): string | undefined {
    return this.#m.documents.open.get(uri)?.text;
  }

  /** Whether the worker that checks is not given this document's text: it did not come out of it (D208). */
  stuck(uri: string): boolean {
    return this.#m.documents.open.get(uri)?.stuck === "held";
  }

  /** What the workers were told goes with that text (D179); none for a document told without. */
  context(uri: string): DocumentContext | undefined {
    return this.#m.documents.open.get(uri)?.context;
  }

  /**
   * Restarts the workers (same variant, same files), and replays initialize and
   * the documents. Does nothing unless the engine is ready, or a restart
   * failed: the next run or activation then tries again.
   */
  async restart(reason: string): Promise<void> {
    const retry = this.#m.state.kind === "failed" && this.#m.workers.started;
    if (this.#m.state.kind !== "ready" && !retry) return;
    await restartEngine(this.#m, reason);
  }

  /**
   * Produces an output for a document, streaming items to `onItems` as they
   * come; resolves with the final result (its items included). Rejects with
   * `Timeout` past the limit, `RpcError` if the worker refused.
   */
  produce(
    params: ProduceParams,
    onItems?: (items: Item[]) => void,
    signal?: AbortSignal,
    limits: RunLimits = {},
  ): Promise<ProduceResult> {
    const { timeoutMs, onStep } = own(limits);
    const run = validate(produceParams, params);
    if (!run.ok)
      return Promise.reject(
        new PlaygroundError("protocol", formatIssues(run.issues), { output: params.output }),
      );
    const during = heard(onItems, onStep);
    const asking = { signal, timeoutMs, during, anew: true };
    return runRequest(this.#m, METHOD.produce, run.value, asking);
  }

  /** A button an item offered. */
  action(
    params: ActionParams,
    onItems?: (items: Item[]) => void,
    signal?: AbortSignal,
    limits: RunLimits = {},
  ): Promise<ProduceResult> {
    const { timeoutMs, onStep } = own(limits);
    const during = heard(onItems, onStep);
    return runRequest(this.#m, METHOD.action, params, { signal, timeoutMs, during, anew: true });
  }

  /** Forgets the session `session` in the workers, or every one (D145). */
  async reset(session?: string): Promise<void> {
    // Only the outputs worker holds sessions; one that never started has none to forget.
    await this.call(METHOD.reset, session === undefined ? {} : { session });
  }

  /** The host no longer shows items holding these refs, and left these sessions (D145). */
  release(refs: string[], sessions: string[] = []): void {
    if (refs.length > 0 || sessions.length > 0)
      this.tell(METHOD.release, { refs, ...(sessions.length > 0 ? { sessions } : {}) });
  }

  /**
   * Sends a connection's request, whose parameters passed its row, and resolves with the checked
   * answer. A row that admits a run or a check starts its role's worker; one that admits nothing
   * does what it says it does while none runs. That one is sent before this returns, so it
   * follows the text told before it; during a restart it waits until the new workers have had
   * `initialize` and the documents, within its own limit, and fails with `ContentModified` if its
   * document changed meanwhile (D147).
   */
  call<P, R>(row: Method<P, R>, params: P, asking: Asking = {}): Promise<R> {
    return callWorkers(this.#m, row, params, asking);
  }

  /** Sends a connection's notification; nothing while no worker of its role runs. */
  tell<P>(row: Method<P>, params: P): void {
    // Nor of a document that the worker was not given (D208, D249).
    const its = row as Method;
    if (serves(this.#m, its) && !heldBack(this.#m, its, params) && !staysHere(this.#m, its, params))
      this.#m.peer.tell(row, params);
  }

  /** Hands a worker the canvas that the run `id` asked for (`METHOD.canvas`, D203), as `Router.canvas` does. */
  canvas(id: Id, given: GivenCanvas, over: CanvasOver): boolean {
    return this.#m.workers.generation.router?.canvas(id, given, over) === true;
  }

  /** Serves a worker's method for `owner`, until it is taken back; it outlives the workers. */
  serve<P, R>(row: Method<P, R>, handler: MethodHandler<P, R>, owner: Owner): Disposer {
    return this.#m.peer.serve(row, handler, owner);
  }

  /** The host features something serves now: what `initialize` may name. */
  hostFeatures(): string[] {
    return this.#m.peer.hostFeatures();
  }

  /** Sends the running workers `initialize` with `params`, then `initialized`; a restart says it again. */
  initialize(
    params: Infer<typeof METHOD.initialize.params>,
    timeoutMs?: number,
  ): Promise<Infer<typeof METHOD.initialize.result>> {
    return initializeWorkers(this.#m, params, timeoutMs);
  }

  /**
   * A worker's message was dropped (D147): one `console.warn` per worker and reason, which names
   * the worker and its roles and holds nothing of the message beyond the reason. A worker that
   * finds more than `MALFORMED_WARNINGS` reasons gets one line more, and then none.
   */
  #warn(reason: string, worker: string | undefined): void {
    const said = this.#warned.get(worker ?? "") ?? new Set<string>();
    this.#warned.set(worker ?? "", said);
    if (said.has(reason) || said.size > MALFORMED_WARNINGS) return;
    said.add(reason);
    const w = this.manifest.workers.find((w) => w.id === worker);
    const who = w ? `its worker ${w.id} (${w.serves.join(", ")})` : "its workers";
    console.warn(
      said.size > MALFORMED_WARNINGS
        ? `paidia: ${this.manifest.id}: ${who} sent more messages that were dropped; they are not said`
        : `paidia: ${this.manifest.id}: a message from ${who} was dropped: ${reason}`,
    );
  }

  /** Stops everything; the engine can be activated again. */
  close(): void {
    closeEngine(this.#m);
  }
}
