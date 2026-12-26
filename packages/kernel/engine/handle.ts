/**
 * A package's engine as the page holds it before and after its code loads (docs/plan.md D141).
 * The engine (`../engine.ts`), its modules, the peer, the router and the frame's launch are one
 * chunk (`./load.ts`), loaded at the first admitted start: a connection admits a check or a run,
 * and inspects the press, before it asks this handle to start anything. Until then the handle
 * answers what a playground reads before a press, and keeps what it is told:
 *
 * - the state (`idle`, or `failed` when the chunk did not load), Run's download and where each
 *   worker goes (`./placement.ts`), by the page's settings as they are when asked, the site's remote;
 * - the documents' text (`./documents.ts`), which admission reads (D149) and which the engine is
 *   told when it is made;
 * - the handlers a connection serves, given to the engine when it is made;
 * - a query that admits nothing: answered as an engine with no worker answers it.
 *
 * Where the site wants it, the handle also makes the package ready ahead of the reader (`preload`,
 * D175); to everything outside it is then still an engine that has not started.
 *
 * At the first start the page's sandbox settings freeze, then the chunk loads (D105, D141). A
 * chunk that failed or was refused, or an engine that could not be made from it, leaves the state
 * `failed` with the reason; the next start loads it again. Once the engine is made, every member is the engine's.
 */

import type { PreloadStage } from "../../data/preload.ts";
import { saveData } from "../../data/save-data.ts";
import { PlaygroundError } from "../../protocol/error.ts";
import { own } from "../../protocol/freeze.ts";
import {
  type DocumentContext,
  ErrorCodes,
  type Id,
  type Infer,
  type Manifest,
  type METHOD,
  type Method,
  ROLES,
  type Role,
} from "../../protocol/index.ts";
import { freezeSandbox } from "../config.ts";
import type { Arriving, Asking, Engine, EngineState } from "../engine.ts";
import { whyNotLoaded } from "../../data/not-loaded.ts";
import type { CanvasOver } from "../router.ts";
import type { GivenCanvas } from "../../sandbox/switch.ts";
import type { Ahead, Prepared } from "./ahead.ts";
import { DocumentsState, type Judge, trackDocument } from "./documents.ts";
import type { Early } from "./early.ts";
import { AHEAD_CODE, ENGINE_CODE } from "./load.ts";
import {
  downloadOf,
  firstPlacement,
  knownUnmet,
  type Missing,
  missingHere,
  type Placing,
  placementOf,
  remoteWorkers,
} from "./placement.ts";
import {
  type Allowed,
  type Isolation,
  type RequirementFacts,
  requirementFacts,
} from "./requirements.ts";
import {
  type Disposer,
  type MethodHandler,
  hostFeaturesOf,
  METHODS,
  type Owner,
  ownRow,
  RpcError,
} from "./rows.ts";

export type { Ahead, Prepared };

/** What the engine's chunk exports. */
export type EngineCode = Awaited<ReturnType<typeof ENGINE_CODE.load>>;

export interface HandleOptions {
  readonly manifest: Manifest;
  /** The site's remote, as placement reads it, and the names a message says. */
  readonly remote?: (Placing & { readonly name: string; readonly host: string }) | undefined;
  /** Which of these probes fail here (default: this browser's). */
  readonly missing?: Missing | undefined;
  /** The engine runs foreign code (D105): what a requirement is judged on (D160). */
  readonly foreign?: boolean | undefined;
  /** How the engine gets an isolated frame (D160); absent: it gets none. */
  readonly isolation?: Isolation | undefined;
  /** Which of the package's variants may run now (D160): asked each time, for the site may say it until the first start. */
  readonly variants?: (() => Allowed | undefined) | undefined;
  /** The directory of its files, and the one of its blobs (`EngineOptions`). */
  readonly base: URL;
  readonly blobs?: URL | undefined;
  /** Why the page starts nothing that the reader did not ask for (D109 row 4), if it says so. */
  readonly refused?: (() => string | undefined) | undefined;
  /** Makes the engine, once its code is here; its first start takes what `ahead` has (D175). */
  make(code: EngineCode, ahead?: Ahead): Engine;
}

/** A handler served before the engine was made. */
interface Kept {
  readonly row: Method;
  readonly handler: MethodHandler<never, unknown>;
  readonly owner: Owner;
  off?: Disposer;
}

export class EngineHandle {
  readonly manifest: Manifest;
  readonly #options: HandleOptions;
  #engine: Engine | undefined;
  #making: Promise<Engine> | undefined;
  /** What the page made ready before the first start (D175). */
  #early: Early | undefined;
  #replaced = false;
  #state: EngineState = { kind: "idle" };
  #failure: unknown;
  /** Counts `close()`: a start that waited for the chunk across one is over. */
  #closes = 0;
  readonly #listeners = new Set<(state: EngineState) => void>();
  readonly #downloads = new Set<() => void>();
  readonly #documents = new DocumentsState();
  #kept: Kept[] = [];

  constructor(given: HandleOptions) {
    // Only what the caller gave: a `remote` on `Object.prototype` is none.
    const options = own(given);
    this.#options = options;
    this.manifest = options.manifest;
  }

  /** Where a start would put each worker now, and the variant it would run. */
  get #first(): ReturnType<typeof firstPlacement> {
    const { manifest, remote, missing = missingHere } = this.#options;
    const unmet = this.#early?.unmet ?? knownUnmet(this.#facts());
    return firstPlacement(manifest, remote, missing, unmet);
  }

  /** What the variants' requirements are judged on now. */
  #facts(): RequirementFacts {
    return requirementFacts(own({ ...this.#options, variants: this.#options.variants?.() }));
  }

  get state(): EngineState {
    return this.#engine?.state ?? this.#state;
  }

  /** Why the engine failed, as the error it threw (`Engine.failure`); before it, why its code did not load. */
  get failure(): unknown {
    if (this.#engine) return this.#engine.failure;
    return this.#state.kind === "failed" ? this.#failure : undefined;
  }

  /** `Engine.remoteAgain`. */
  get remoteAgain(): number | undefined {
    return this.#engine?.remoteAgain;
  }

  /** `Engine.resting`: nothing slept before the engine. */
  resting(role?: Role): "asleep" | "waking" | undefined {
    return this.#engine?.resting(role);
  }

  /** `Engine.wake`. */
  wake(): void {
    this.#engine?.wake();
  }

  onState(handler: (state: EngineState) => void): () => void {
    this.#listeners.add(handler);
    return () => this.#listeners.delete(handler);
  }

  /** The ids of the workers that run on the remote now, or would at the next start. */
  get remoteWorkers(): string[] {
    return this.#engine?.remoteWorkers ?? remoteWorkers(this.manifest, this.#first.away);
  }

  /** The remote this engine may use, if the site named one for it. */
  get remote(): { name: string; host: string } | undefined {
    const remote = this.#options.remote;
    return remote ? { name: remote.name, host: remote.host } : undefined;
  }

  /** The variant the reader would get, and its download in bytes (compressed) for every role. */
  get download(): { variant: number; runtime: string; bytes: number } {
    return this.downloadOf(ROLES);
  }

  /** What the reader downloads for `roles` (`Engine.downloadOf`). */
  downloadOf(roles: readonly Role[]): { variant: number; runtime: string; bytes: number } {
    if (this.#engine) return this.#engine.downloadOf(roles);
    const { choice, away } = this.#first;
    const placement = placementOf(this.manifest, away);
    return downloadOf(this.manifest, choice.index, placement, roles, this.#early?.files);
  }

  /** The files on their way (`Engine.arriving`); those that come ahead of a start are not told (D175). */
  get arriving(): Arriving | undefined {
    return this.#engine?.arriving;
  }

  /** `handler` is called when what `downloadOf`, `arriving`, `stuck` or `resting` says changed though the state did not (D175, D178, D208, D240). */
  onDownload(handler: () => void): () => void {
    this.#downloads.add(handler);
    return () => this.#downloads.delete(handler);
  }

  #downloaded = (): void => {
    for (const h of [...this.#downloads]) h();
  };

  /** What the two sides named at `initialize`: nothing before the engine. */
  get negotiated(): { host: readonly string[]; worker: readonly string[]; locale?: string } {
    return this.#engine?.negotiated ?? { host: [], worker: [] };
  }

  /** The open documents' current text, as the workers last heard it or will. */
  text(uri: string): string | undefined {
    return this.#engine ? this.#engine.text(uri) : this.#documents.open.get(uri)?.text;
  }

  /** `Engine.stuck`: before the engine nothing was checked. */
  stuck(uri: string): boolean {
    return this.#engine?.stuck(uri) === true;
  }

  /** What the workers were told goes with that text, or will be (D179). */
  context(uri: string): DocumentContext | undefined {
    return this.#engine ? this.#engine.context(uri) : this.#documents.open.get(uri)?.context;
  }

  /** `Engine.sync`; before the engine, the text is kept for it, and no worker runs to be told. */
  sync<P>(row: Method<P>, params: P, admit?: Judge, context?: DocumentContext): void {
    if (this.#engine) this.#engine.sync(row, params, admit, context);
    else trackDocument(this.#documents, this.manifest, row as Method, params, admit, context);
  }

  /** `Engine.keepHere`. */
  keepHere(uri: string, here: boolean): void {
    const doc = this.#documents.open.get(uri);
    if (this.#engine) this.#engine.keepHere(uri, here);
    else if (doc) doc.here = here;
  }

  /** `Engine.goes`. */
  goes(uri: string): boolean {
    return this.#engine ? this.#engine.goes(uri) : this.#documents.open.get(uri)?.here === false;
  }

  /** `Engine.tell`: nothing while no worker runs. */
  tell<P>(row: Method<P>, params: P): void {
    this.#engine?.tell(row, params);
  }

  /** `Engine.canvas`: no run asked for one before the engine was made. */
  canvas(id: Id, given: GivenCanvas, over: CanvasOver): boolean {
    return this.#engine?.canvas(id, given, over) === true;
  }

  /** `Engine.serve`; before the engine, kept for it, with the peer's checks. */
  serve<P, R>(row: Method<P, R>, handler: MethodHandler<P, R>, owner: Owner): Disposer {
    if (this.#engine) return this.#engine.serve(row, handler, owner);
    ownRow(METHODS, row as Method, "worker");
    if (this.#kept.some((k) => k.row === row && k.owner === owner))
      throw new TypeError(`${row.name} has a handler already`);
    const kept: Kept = {
      row: row as Method,
      handler: handler as MethodHandler<never, unknown>,
      owner,
    };
    this.#kept.push(kept);
    let served = true;
    return () => {
      if (!served) return;
      served = false;
      this.#kept = this.#kept.filter((k) => k !== kept);
      kept.off?.();
    };
  }

  /** The host features something serves now: what `initialize` may name. */
  hostFeatures(): string[] {
    return this.#engine?.hostFeatures() ?? hostFeaturesOf(this.#kept.map((k) => k.row));
  }

  /**
   * `Engine.call`. A row that admits a run or a check starts the engine; one that admits nothing
   * is answered as by an engine none of whose workers runs.
   */
  call<P, R>(row: Method<P, R>, params: P, asking: Asking = {}): Promise<R> {
    if (this.#engine) return this.#engine.call(row, params, asking);
    if (row.admits === "none") {
      if (row.idle === "skip") return Promise.resolve(null as R);
      const why = this.#state.kind === "failed" ? `: ${this.#state.reason}` : "";
      return Promise.reject(
        new RpcError(
          ErrorCodes.ServerNotInitialized,
          `${row.name}: no worker of its role runs${why}`,
        ),
      );
    }
    return this.#started().then((engine) => engine.call(row, params, asking));
  }

  /** `Engine.activate`, once the engine's code is here. */
  async activate(
    roles: readonly Role[] = ROLES,
    options: { initialize?: unknown } = {},
  ): Promise<void> {
    return (await this.#started()).activate(roles, options);
  }

  /** `Engine.initialize`, once the engine's code is here. */
  async initialize(
    params: Infer<typeof METHOD.initialize.params>,
    timeoutMs?: number,
  ): Promise<Infer<typeof METHOD.initialize.result>> {
    return (await this.#started()).initialize(params, timeoutMs);
  }

  /**
   * Makes the package ready ahead of the reader (D175): with `files` its files are downloaded, with
   * `engine` its workers for `roles` are then started and wait, told nothing (`./early.ts`). The
   * state stays as it is. Never for foreign code, nor with Save-Data or on 2G; in a hidden document, once
   * it is shown. `there` says whether the playground that asks is still in the page. Resolves with
   * what came of it; never rejects.
   */
  async preload(
    stage: PreloadStage,
    roles: readonly Role[],
    there: () => boolean = () => true,
  ): Promise<Prepared> {
    if (this.#options.foreign || this.#replaced || saveData()) return { ready: false };
    // A start took over before: it goes on, or it ended.
    if (this.#engine) return { ready: !["idle", "failed"].includes(this.#engine.state.kind) };
    const closes = this.#closes;
    const codes = await Promise.all([ENGINE_CODE.load(), AHEAD_CODE.load()]).catch(() => undefined);
    // One takes over now.
    if (this.#making) return { ready: true };
    if (!codes || closes !== this.#closes) return { ready: false };
    const [code, { Early }] = codes;
    this.#early ??= new Early(this.#options, {
      facts: () => this.#facts(),
      make: (ahead) => this.#options.make(code, ahead),
      changed: this.#downloaded,
    });
    return this.#early.preload(stage, roles, there);
  }

  /** Whether an engine, if one was made, waits: no admitted start took it yet (D175). */
  get waits(): boolean {
    return this.#engine === undefined;
  }

  /** The registry made the package again: nothing is made ready here any more, and what was is let go. */
  replaced(): void {
    this.#replaced = true;
    this.#early?.drop();
    this.#early = undefined;
  }

  /** A worker waits on the remote for room (`Engine.noteQueued`). */
  noteQueued(place: number): void {
    this.#engine?.noteQueued(place);
  }

  /** Stops everything; the engine can be activated again. */
  close(): void {
    this.#closes++;
    if (this.#engine) {
      this.#engine.close();
      return;
    }
    this.#early?.drop();
    this.#early = undefined;
    this.#documents.open.clear();
    this.#set({ kind: "idle" });
  }

  /** The engine, made for a start; a `close()` while its code loads ends the start. */
  async #started(): Promise<Engine> {
    const closes = this.#closes;
    const engine = this.#engine ?? (await this.#make());
    if (closes !== this.#closes) throw new PlaygroundError("cancelled", "the connection closed");
    return engine;
  }

  #make(): Promise<Engine> {
    if (this.#making) return this.#making;
    // What decides where code runs stops changing at the first start, before its code loads (D105).
    freezeSandbox();
    const making = ENGINE_CODE.load().then(
      (code) => this.#take(code),
      async (cause: unknown) => this.#fail(await whyNotLoaded("the engine's code", cause)),
    );
    this.#making = making;
    return making;
  }

  /**
   * Makes the engine, or takes the one that waits (D175), and gives it the documents and the
   * handlers; the handle's own only once all moved. If any of it throws, the start fails, and the next
   * one makes the engine anew.
   */
  #take(code: EngineCode): Engine {
    const moved: Disposer[] = [];
    const early = this.#early;
    this.#early = undefined;
    const waiting = early?.take();
    try {
      const engine = waiting ?? this.#options.make(code, early?.files);
      for (const [uri, { context, languageId, version, text, here }] of this.#documents.open)
        engine.keep({ textDocument: { uri, languageId, version, text } }, context, here);
      for (const kept of this.#kept)
        moved.push(engine.serve(kept.row as Method<never>, kept.handler, kept.owner));
      engine.onState((state) => this.#emit(state));
      engine.onArriving(this.#downloaded);
      for (const [i, kept] of this.#kept.entries()) kept.off = moved[i] as Disposer;
      this.#kept = [];
      this.#documents.open.clear();
      this.#engine = engine;
      // It started already, or is about to be ready: nobody was told yet.
      if (engine.state.kind !== "idle") this.#emit(engine.state);
      return engine;
    } catch (cause) {
      for (const off of moved) off();
      waiting?.close();
      early?.drop();
      const why = cause instanceof Error ? cause.message : String(cause);
      return this.#fail(
        new PlaygroundError("protocol", `the engine could not be made: ${why}`, {}, { cause }),
      );
    }
  }

  /** The start failed: the state says why, and the next start loads the chunk again. */
  #fail(error: PlaygroundError): never {
    this.#making = undefined;
    this.#failure = error;
    this.#set({ kind: "failed", reason: error.message });
    throw error;
  }

  #set(state: EngineState): void {
    this.#state = state;
    this.#emit(state);
  }

  #emit(state: EngineState): void {
    for (const h of [...this.#listeners]) h(state);
  }
}
