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
 * At the first start the page's sandbox settings freeze, then the chunk loads (D105, D141). A
 * chunk that failed or was refused, or an engine that could not be made from it, leaves the state
 * `failed` with the reason; the next start loads it again. Once the engine is made, every member is the engine's.
 */

import { PlaygroundError } from "../../protocol/error.ts";
import { own } from "../../protocol/freeze.ts";
import {
  ErrorCodes,
  type Infer,
  type Manifest,
  METHOD,
  type Method,
  ROLES,
  type Role,
} from "../../protocol/index.ts";
import { freezeSandbox } from "../config.ts";
import type { Asking, Engine, EngineState } from "../engine.ts";
import { DocumentsState, openDocuments, trackDocument } from "./documents.ts";
import { ENGINE_CODE } from "./load.ts";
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
import { type Allowed, type Isolation, requirementFacts } from "./requirements.ts";
import {
  type Disposer,
  type Handler,
  hostFeaturesOf,
  METHODS,
  type Owner,
  ownRow,
  RpcError,
} from "./rows.ts";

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
  /** Makes the engine, once its code is here. */
  make(code: EngineCode): Engine;
}

/** A handler served before the engine was made. */
interface Kept {
  readonly row: Method;
  readonly handler: Handler<never, unknown>;
  readonly owner: Owner;
  off?: Disposer;
}

export class EngineHandle {
  readonly manifest: Manifest;
  readonly #options: HandleOptions;
  #engine: Engine | undefined;
  #making: Promise<Engine> | undefined;
  #state: EngineState = { kind: "idle" };
  #failure: unknown;
  /** Counts `close()`: a start that waited for the chunk across one is over. */
  #closes = 0;
  readonly #listeners = new Set<(state: EngineState) => void>();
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
    const { manifest, remote, missing = missingHere, variants } = this.#options;
    const facts = requirementFacts(own({ ...this.#options, variants: variants?.() }));
    return firstPlacement(manifest, remote, missing, knownUnmet(facts));
  }

  get state(): EngineState {
    return this.#engine?.state ?? this.#state;
  }

  /** Why the engine failed, as the error it threw (`Engine.failure`); before it, why its code did not load. */
  get failure(): unknown {
    if (this.#engine) return this.#engine.failure;
    return this.#state.kind === "failed" ? this.#failure : undefined;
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
    return downloadOf(this.manifest, choice.index, placementOf(this.manifest, away), roles);
  }

  /** What the two sides named at `initialize`: nothing before the engine. */
  get negotiated(): { host: readonly string[]; worker: readonly string[]; locale?: string } {
    return this.#engine?.negotiated ?? { host: [], worker: [] };
  }

  /** The open documents' current text, as the workers last heard it or will. */
  text(uri: string): string | undefined {
    return this.#engine ? this.#engine.text(uri) : this.#documents.open.get(uri)?.text;
  }

  /** `Engine.sync`; before the engine, the text is kept for it, and no worker runs to be told. */
  sync<P>(row: Method<P>, params: P, admit?: (text: string | undefined) => void): void {
    if (this.#engine) this.#engine.sync(row, params, admit);
    else trackDocument(this.#documents, this.manifest, row as Method, params, admit);
  }

  /** `Engine.tell`: nothing while no worker runs. */
  tell<P>(row: Method<P>, params: P): void {
    this.#engine?.tell(row, params);
  }

  /** `Engine.serve`; before the engine, kept for it, with the peer's checks. */
  serve<P, R>(row: Method<P, R>, handler: Handler<P, R>, owner: Owner): Disposer {
    if (this.#engine) return this.#engine.serve(row, handler, owner);
    ownRow(METHODS, row as Method, "worker");
    if (this.#kept.some((k) => k.row === row && k.owner === owner))
      throw new TypeError(`${row.name} has a handler already`);
    const kept: Kept = { row: row as Method, handler: handler as Handler<never, unknown>, owner };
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
    this.#documents.open.clear();
    this.#set({ kind: "idle" });
  }

  /** The engine, made for a start; a `close()` while its code loads ends the start. */
  async #started(): Promise<Engine> {
    const closes = this.#closes;
    const engine = this.#engine ?? (await this.#make());
    if (closes !== this.#closes) throw new Error("the connection closed");
    return engine;
  }

  #make(): Promise<Engine> {
    if (this.#making) return this.#making;
    // What decides where code runs stops changing at the first start, before its code loads (D105).
    freezeSandbox();
    const making = ENGINE_CODE.load().then(
      (code) => this.#take(code),
      (cause: unknown) => this.#fail("the engine's code did not load", cause),
    );
    this.#making = making;
    return making;
  }

  /**
   * Makes the engine and gives it the documents and the handlers; the handle's own only once all
   * moved. If any of it throws, the start fails as a chunk that did not load does.
   */
  #take(code: EngineCode): Engine {
    const moved: Disposer[] = [];
    try {
      const engine = this.#options.make(code);
      for (const opened of openDocuments(this.#documents)) engine.sync(METHOD.didOpen, opened);
      for (const kept of this.#kept)
        moved.push(engine.serve(kept.row as Method<never>, kept.handler, kept.owner));
      engine.onState((state) => this.#emit(state));
      for (const [i, kept] of this.#kept.entries()) kept.off = moved[i] as Disposer;
      this.#kept = [];
      this.#documents.open.clear();
      this.#engine = engine;
      return engine;
    } catch (cause) {
      for (const off of moved) off();
      return this.#fail("the engine could not be made", cause);
    }
  }

  /** The start failed: the state says why, and the next start loads the chunk again. */
  #fail(what: string, cause: unknown): never {
    this.#making = undefined;
    const error = new PlaygroundError(
      "network",
      `${what}: ${cause instanceof Error ? cause.message : String(cause)}`,
      {},
      { cause },
    );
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
