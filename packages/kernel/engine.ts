/**
 * One language's engine on a page (docs/plan.md D5, D8; docs/protocol.md §3–§4):
 * shared by every playground of that language.
 *
 * - **Variant.** The first index whose probes all pass, for every worker
 *   (a worker with fewer variants keeps its last). If a worker turns out
 *   unavailable while starting, the next index, for the rest of the page.
 * - **Activation, by role (D113).** `activate(roles)` fetches the files of the workers
 *   those roles need (`outputs`: Run and the other outputs; `lsp`: the editor's server), checks
 *   each sha256, and starts them in one sandbox (`Launcher`): the `eval` frame if any variant
 *   needs it, else the `wasm` one. A file two workers list is fetched once, by hash. A role
 *   that starts later joins the router (`Router.join`): it is initialized with the page's
 *   `initialize` and sent the open documents, and the engine's state stays `ready`.
 * - **Placement (D93).** Each worker runs in the sandbox or on the site's
 *   remote, by the worker: one with no variant runs only on the remote, and fails
 *   alone if it refuses; with `prefer: "remote"` every worker tries it first and a
 *   browser variant takes over if the remote refuses; with `prefer: "local"` a package no browser
 *   variant runs on is offered the remote at the next start. A worker goes to the
 *   remote only when `allowed()` says the reader (or the site) consented.
 * - **Connection.** `call`, `tell`, `sync`, `serve` and `initialize` are what a page's
 *   connection says to the workers, by the protocol's rows, over one `Peer` (D133). The
 *   engine keeps what `initialize` named and every open document's text, so that it can
 *   restart the workers and replay both. `channel` is the same for a client of strings, under
 *   Node and in the tests' harness.
 * - **Language-server watchdog** (D50). An editor request the workers leave
 *   unanswered for `languageTimeoutMs` (60 s) restarts them: a check that
 *   never ends (a macro, a splice, a slow document) would otherwise hold the
 *   editor until the page reloads.
 * - **Outputs.** `produce` and `action` stream items, time out (cancel, wait
 *   250 ms, restart), and fail with `Timeout` when they do. A worker that
 *   announces its steps (`playground/progress`, D57) is timed per step. A cancelled one has the
 *   rest of its limit to end, or the workers restart too. The session
 *   batches document changes: `session.flush()` before `produce`, so the worker has the
 *   text the reader sees.
 */
import type { Fallback } from "../data/snapshot.ts";
import {
  blobName,
  checkRunInputs,
  defaultTimeout,
  ErrorCodes,
  failure,
  formatIssues,
  hostNegotiation,
  type Infer,
  type Id,
  isNotification,
  isRequest,
  isResponse,
  type Item,
  type Manifest,
  type Message,
  METHOD,
  type Method,
  notification,
  type ActionParams,
  PlaygroundError,
  type ProduceParams,
  parseMessage,
  type Policy,
  type Probe,
  type ProduceResult,
  produceParams,
  type FileEntry,
  type Role,
  ROLES,
  roleBytes,
  storedPieces,
  type Trigger,
  type Variant,
  validate,
  workerFeatures,
  workersFor,
} from "../protocol/index.ts";
import { applyChanges, type Position as Pos } from "../protocol/text.ts";
import { featuresNamed } from "../protocol/outputs.ts";
import { own } from "../protocol/freeze.ts";
import { type Channel, Listeners, textOf } from "./channel.ts";
import { freezeSandbox } from "./config.ts";
import { sha256 } from "./hash.ts";
import { decodeBlob } from "../data/encoding.ts";
import { missingProbes } from "./probes.ts";
import {
  type Disposer,
  type Handler,
  type Owner,
  Peer,
  RpcError,
  rowOf,
  type Sending,
  type Serving,
  type Speaker,
  serve,
  Timeout,
} from "./peer.ts";
import { Router, type RoutedWorker } from "./router.ts";
import type { Launched, Launcher } from "./sandbox.ts";

export type EngineState =
  | { kind: "idle" }
  | { kind: "loading"; loaded: number; total: number }
  /** The files are here; the workers start. */
  | {
      kind: "starting" /** The places ahead of this start on a remote with no room. */;
      queued?: number;
    }
  | { kind: "ready"; variant: number; fallback?: string; fallbackInfo?: Fallback }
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
  blobs?: URL;
  /** Opens a sandbox for a policy (`openFrame` with that policy's frame document). */
  launch(policy: Policy): Promise<Launcher>;
  fetch?: (url: URL) => Promise<Response>;
  /** Which of these probes fail here (default: `missingProbes`). */
  missing?: (probes: readonly string[]) => readonly string[];
  /** How long the workers may leave an editor request unanswered before a restart (60 s). */
  languageTimeoutMs?: number;
  /** The remote this engine's playgrounds use, if any (D93). */
  remote?: EngineRemote;
}

/** What a caller may say about one request's limits. */
export interface RunLimits {
  /** The limit per request or per announced step, in ms (default: the output's own). */
  timeoutMs?: number;
  /** A step the worker announces begins. */
  onStep?: (step: string) => void;
}

/** What a connection says beside a call's parameters. */
export type Asking = Pick<Sending, "signal" | "timeoutMs" | "during" | "owner">;

/** The code of an error that says no worker runs for this. */
const NOT_RUNNING = ErrorCodes.ServerNotInitialized;

/** The handlers of a run, for what its worker sends meanwhile. */
export const heard = (
  onItems: (items: Item[]) => void = () => {},
  onStep: (step: string) => void = () => {},
): Serving[] => [
  serve(METHOD.items, ({ items }) => onItems(items)),
  serve(METHOD.progress, ({ step }) => onStep(step)),
];

/** The roles whose workers take a message of `row`. */
const rolesOf = ({ role }: Method): readonly Role[] => (role === "every" ? ROLES : [role]);

const TYPES: Record<string, string> = {
  js: "text/javascript",
  mjs: "text/javascript",
  wasm: "application/wasm",
  json: "application/json",
};

export class Engine {
  readonly manifest: Manifest;
  readonly #options: EngineOptions;
  readonly #listeners = new Listeners();
  readonly #stateListeners = new Set<(state: EngineState) => void>();
  #state: EngineState = { kind: "idle" };
  #variant: number;
  #fallback: string | undefined;
  /** Why the first variant is not the one in use, as data (D69). */
  #fallbackInfo: Fallback | undefined;
  #launcher: Launcher | undefined;
  #launcherPolicy: Policy | undefined;
  /** The launched workers, by their index in the manifest: those whose role started. */
  #launched: (Launched | undefined)[] = [];
  /** The workers that ran since the engine was last closed: a restart starts these again. */
  readonly #ran = new Set<number>();
  /** The remote's launcher, once a worker went there. */
  #remoteLauncher: Launcher | undefined;
  /**
   * Which workers (by index in the manifest) go to the remote though they have a browser variant:
   * with `prefer: "remote"`, and once no browser variant runs here, every one whose roles the
   * remote takes (D125). A refusal clears only the workers of the start it ended.
   */
  #away: boolean[];
  #router: Router | undefined;
  /** What the kernel itself says to the workers and hears from them; it outlives a restart. */
  readonly #peer = new Peer({
    send: (message) => this.#router?.post(message),
    negotiated: () => this.negotiated,
    malformed: (reason) => this.onMalformed(reason),
  });
  /** Each file fetched, by what is stored (D113): a file two workers list is one Blob. */
  readonly #fileBlobs = new Map<string, Promise<Blob>>();
  /** The activation of each set of roles, shared by every call for it. */
  readonly #activations = new Map<string, Promise<void>>();
  /** The activations run one after another: they share the sandbox and the router. */
  #chain: Promise<void> = Promise.resolve();
  /** The restart in progress: runs wait for it. */
  #restarting: Promise<void> | undefined;
  /** Whether the workers ever ran: only then can a failed restart be retried. */
  #started = false;
  /** Counts `close()`s: a restart that began before one stops itself. */
  #epoch = 0;
  #initialize: unknown;
  /** The `initialize` params the activation in progress hands a joining worker (`activate`). */
  #joinWith: unknown;
  /** The id of the `initialize` request, to know its answer (D84). */
  #initializeId: Id | undefined;
  #workerFeatures: string[] = [];
  /** What made the engine fail last, as thrown. */
  #failure: unknown;
  /** Why each worker that runs only on the remote was refused there, until it runs. */
  readonly #refusals = new Map<number, PlaygroundError>();
  readonly #documents = new Map<string, { languageId: string; version: number; text: string }>();
  /** The requests in flight of the clients on `channel`, answered with an error if the workers restart. */
  readonly #pending = new Set<Id>();
  /** The watchdog's timer for each of those requests (D50). */
  readonly #watch = new Map<Id, ReturnType<typeof setTimeout>>();
  /** Reasons the engine could not use something a worker said. */
  onMalformed: (reason: string) => void = () => {};

  constructor(options: EngineOptions) {
    this.#options = options;
    this.manifest = options.manifest;
    this.#away = this.#taken().map((taken) => taken && options.remote?.prefer === "remote");
    this.#variant = this.#choose(0);
    if (this.#variant > 0) {
      const probes = this.#variantsAt(0).flatMap((v) => v?.probes ?? []);
      const missing = (options.missing ?? ((p: readonly string[]) => missingProbes(p as never)))(
        probes,
      );
      if (missing.length > 0)
        this.#fallbackInfo = { kind: "missing", probes: [...missing] as Probe[] };
    }
  }

  get state(): EngineState {
    return this.#state;
  }

  /**
   * What the two sides named at `initialize` (D84): the host's features and
   * locale as the page sent them, the worker's features from its answer. Empty
   * until the page's client has initialised; an old worker names none.
   */
  get negotiated(): { host: readonly string[]; worker: readonly string[]; locale?: string } {
    const { features, locale } = hostNegotiation(this.#initialize);
    return { host: features, worker: this.#workerFeatures, ...(locale ? { locale } : {}) };
  }

  /** The worker's `initialize` answer: its features, if it named a valid list. */
  #readFeatures(result: unknown): void {
    this.#workerFeatures = workerFeatures(result);
    const named = featuresNamed(result);
    if (named !== undefined && this.#workerFeatures.length === 0 && !isEmptyList(named))
      this.onMalformed("initialize: features is not a list of distinct feature names");
  }

  onState(handler: (state: EngineState) => void): () => void {
    this.#stateListeners.add(handler);
    return () => this.#stateListeners.delete(handler);
  }

  #fallbackFields(): { fallback?: string; fallbackInfo?: Fallback } {
    return {
      ...(this.#fallback ? { fallback: this.#fallback } : {}),
      ...(this.#fallbackInfo ? { fallbackInfo: this.#fallbackInfo } : {}),
    };
  }

  #set(state: EngineState): void {
    this.#state = state;
    for (const h of [...this.#stateListeners]) h(state);
  }

  /** How many variants the package offers (the most of any worker; one, for a package of remote workers only). */
  get #count(): number {
    return Math.max(1, ...this.manifest.workers.map((w) => w.variants.length));
  }

  /** Each worker's variant at `index`; undefined for a worker with none, which runs only on a remote. */
  #variantsAt(index: number): (Variant | undefined)[] {
    return this.manifest.workers.map((w) => w.variants[Math.min(index, w.variants.length - 1)]);
  }

  /** The first index from `from` whose probes all pass; the last if none does. */
  #choose(from: number): number {
    const missing = this.#options.missing ?? ((p: readonly string[]) => missingProbes(p as never));
    for (let i = from; i < this.#count; i++) {
      const probes = this.#variantsAt(i).flatMap((v) => v?.probes ?? []);
      if (missing(probes).length === 0) return i;
    }
    return this.#count - 1;
  }

  /**
   * Whether the remote takes each worker's roles (D125), in the manifest's order. A worker that
   * also serves a role it does not take stays: that role would leave too.
   */
  #taken(): boolean[] {
    const { roles = ROLES } = this.#options.remote ?? {};
    return this.manifest.workers.map((w) => w.serves.every((r) => roles.includes(r)));
  }

  /**
   * Where each worker runs now, in the manifest's order: `true` on the remote. A worker with no
   * variant always does; the others do while they are `#away`.
   */
  #placement(): boolean[] {
    return this.manifest.workers.map((w, i) => w.variants.length === 0 || this.#away[i] === true);
  }

  /** The ids of the workers that run on the remote now, or would at the next start. */
  get remoteWorkers(): string[] {
    const placement = this.#placement();
    return this.manifest.workers.filter((_, i) => placement[i]).map((w) => w.id);
  }

  /** The remote this engine may use, if the site named one for it. */
  get remote(): { name: string; host: string } | undefined {
    const remote = this.#options.remote;
    return remote ? { name: remote.name, host: remote.host } : undefined;
  }

  /** A worker waits on the remote for room, with this many places ahead (D93). */
  noteQueued(place: number): void {
    if (this.#state.kind === "starting" || this.#state.kind === "restarting")
      this.#set({ kind: "starting", queued: place });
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
    const placement = this.#placement();
    const variants = this.#variantsAt(this.#variant);
    const local = workersFor(this.manifest, roles).flatMap((i) => {
      const v = variants[i];
      return v !== undefined && !placement[i] ? [v] : [];
    });
    return {
      variant: this.#variant,
      runtime: local.length === 0 ? "remote" : local.map((v) => v.runtime).join("+"),
      bytes: roleBytes(this.manifest, this.#variant, roles, (i) => placement[i] === true).bytes,
    };
  }

  /**
   * Why the engine failed, as the error it threw; while it is ready, why the remote refused the
   * workers that run only there.
   */
  get failure(): unknown {
    if (this.#state.kind === "failed") return this.#failure;
    return this.#refusals.values().next().value;
  }

  /**
   * Downloads and starts the workers `roles` need (all roles by default); safe to call again (it
   * shares the first call). A role that starts after another joins the running workers and
   * leaves the state as it is; the first start moves it through `loading` and `starting`.
   * `initialize` is the `initialize` params a late worker is initialized with, in place of the
   * ones the page sent first (the language-server session's own, D113).
   */
  activate(roles: readonly Role[] = ROLES, options: { initialize?: unknown } = {}): Promise<void> {
    const key = [...new Set(roles)].sort().join();
    let activation = this.#activations.get(key);
    if (!activation) {
      const run = this.#chain.then(async () => {
        this.#joinWith = options.initialize;
        try {
          await this.#activate(roles);
        } finally {
          this.#joinWith = undefined;
        }
      });
      this.#chain = run.catch(() => {});
      activation = run.catch((error: unknown) => {
        this.#activations.delete(key);
        throw error;
      });
      this.#activations.set(key, activation);
    }
    return activation;
  }

  /** Whether the workers `role` needs are running. */
  #has(role: Role): boolean {
    return workersFor(this.manifest, [role]).every((i) => this.#launched[i] !== undefined);
  }

  async #activate(roles: readonly Role[]): Promise<void> {
    await this.#restarting;
    /** The workers of this start that run only on the remote, once it refused them. */
    let refused: { workers: number[]; error: PlaygroundError } | undefined;
    for (;;) {
      // Nothing of this engine runs yet: a first start, with a state of its own and a variant to fall back from.
      const first = !this.#started;
      const placement = this.#placement();
      const wanted = workersFor(this.manifest, roles).filter(
        (i) => !this.#ran.has(i) && !refused?.workers.includes(i),
      );
      if (wanted.length === 0 && !first) return;
      // A file that does not come is no reason for another variant: that is for a worker that will not start.
      const files = await this.#fetch(this.#variant, placement, wanted, first).catch(
        (error: unknown) => {
          if (first) return this.#fail(error);
          throw error;
        },
      );
      try {
        if (first) this.#set({ kind: "starting" });
        await this.#start(files, placement, wanted);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        if (
          error instanceof PlaygroundError &&
          error.code.startsWith("remote-") &&
          wanted.some((i) => placement[i])
        ) {
          // The remote said no (maintenance, no room, a build it lacks) or went away. Of this
          // start's workers, those with a browser variant run here, for the rest of the page's life,
          // and one that has none fails alone; no worker of another start moves (D93, D113, D125).
          const here = wanted.filter((i) => this.manifest.workers[i]?.variants.length);
          const only = wanted.filter((i) => !here.includes(i));
          if (error.code !== "remote-consent") for (const i of only) this.#refusals.set(i, error);
          if (error.code === "remote-consent" || here.length === 0) {
            if (first) return this.#fail(error);
            throw error;
          }
          if (only.length > 0) refused = { workers: only, error };
          if (here.some((i) => placement[i])) {
            for (const i of here) this.#away[i] = false;
            this.#fallback = reason;
            this.#fallbackInfo = { kind: "refused", error };
          }
          continue;
        }
        // A role that starts later fails on its own: what runs goes on.
        if (!first) throw error;
        if (this.#variant + 1 >= this.#count) {
          // No browser variant runs here: the remote is on offer for the roles it takes at the next
          // press, which asks first.
          if (this.#options.remote) this.#away = this.#taken();
          return this.#fail(error);
        }
        // Unavailable here: the next variant, for the rest of the page's life.
        this.#fallback = reason;
        this.#fallbackInfo = {
          kind: "refused",
          error:
            error instanceof PlaygroundError
              ? error
              : new PlaygroundError("worker-failed", reason, {}, { cause: error }),
        };
        this.#variant = this.#choose(this.#variant + 1);
        continue;
      }
      if (first) this.#set({ kind: "ready", variant: this.#variant, ...this.#fallbackFields() });
      if (refused) throw refused.error;
      return;
    }
  }

  /** A first start failed: the state says so, and the caller gets the error. */
  #fail(error: unknown): never {
    this.#failure = error;
    this.#set({ kind: "failed", reason: error instanceof Error ? error.message : String(error) });
    throw error;
  }

  /**
   * The files of the variant at `index` for the `wanted` workers that run here, `{}` for the
   * others (they run on the remote, which holds the package, or are not wanted). Each stored
   * piece is fetched once, by hash, whichever file or worker lists it, and a file already
   * fetched for another worker is not fetched again (D113).
   */
  async #fetch(
    index: number,
    placement: boolean[],
    wanted: number[],
    report: boolean,
  ): Promise<Record<string, Blob>[]> {
    const variants = this.#variantsAt(index).map((v, i) =>
      wanted.includes(i) && !placement[i] ? v : undefined,
    );
    const key = (f: FileEntry) =>
      `${f.encoding ?? ""}:${f.decoded ?? ""}:${extensionOf(f.path)}:${storedPieces(f)
        .map((p) => p.hash)
        .join(",")}`;
    const todo = new Map<string, FileEntry>();
    for (const v of variants)
      for (const f of v?.files ?? []) {
        const k = key(f);
        if (!this.#fileBlobs.has(k) && !todo.has(k)) todo.set(k, f);
      }
    const doFetch = this.#options.fetch ?? ((url: URL) => fetch(url));
    // The pieces of the files still to fetch, each once.
    const pieces = new Map<string, Promise<ArrayBuffer>>();
    const sizes = new Map<string, number>();
    for (const f of todo.values())
      for (const piece of f.parts ?? [{ path: f.path, hash: f.hash, compressed: f.compressed }])
        sizes.set(piece.hash, piece.compressed);
    const total = [...sizes.values()].reduce((n, m) => n + m, 0);
    let loaded = 0;
    if (report && todo.size > 0) this.#set({ kind: "loading", loaded, total });
    const piece = (
      file: FileEntry,
      part: { path: string; hash: string; compressed: number },
    ): Promise<ArrayBuffer> => {
      let pending = pieces.get(part.hash);
      if (!pending) {
        pending = this.#piece(doFetch, file, part).then((buffer) => {
          loaded += part.compressed;
          if (report) this.#set({ kind: "loading", loaded, total });
          return buffer;
        });
        pieces.set(part.hash, pending);
      }
      return pending;
    };
    for (const [k, file] of todo) {
      const made = this.#file(file, (part) => piece(file, part));
      this.#fileBlobs.set(k, made);
      made.catch(() => {
        if (this.#fileBlobs.get(k) === made) this.#fileBlobs.delete(k);
      });
    }
    return Promise.all(
      variants.map(async (variant) => {
        if (!variant) return {};
        const entries = await Promise.all(
          variant.files.map(
            async (file) => [file.path, await this.#fileBlobs.get(key(file))] as const,
          ),
        );
        return Object.fromEntries(entries) as Record<string, Blob>;
      }),
    );
  }

  /** One stored piece, fetched and checked against the manifest's hash. */
  async #piece(
    doFetch: (url: URL) => Promise<Response>,
    file: FileEntry,
    piece: { path: string; hash: string },
  ): Promise<ArrayBuffer> {
    const url = this.#options.blobs
      ? new URL(blobName(piece.hash, file.path), this.#options.blobs)
      : new URL(piece.path, this.#options.base);
    const response = await doFetch(url).catch((cause: unknown) => {
      throw new PlaygroundError(
        "network",
        `${piece.path}: ${cause instanceof Error ? cause.message : String(cause)}`,
        { url: url.href },
        { cause },
      );
    });
    if (!response.ok)
      throw new PlaygroundError("network", `${piece.path}: HTTP ${response.status}`, {
        url: url.href,
      });
    const part = await response.arrayBuffer();
    const hash = await sha256(part);
    if (hash !== undefined && hash !== piece.hash)
      throw new PlaygroundError(
        "integrity",
        `${piece.path} is not the file the manifest lists (sha256 differs)`,
        { url: url.href },
      );
    return part;
  }

  /**
   * A file stored in parts: each part checked against the manifest, then one Blob of them all,
   * with no joined copy (Haskell's is 128 MiB). The whole needs no hash of its own here: its
   * parts' come from the same manifest, and the conformance kit checks the whole at build time.
   * An encoded file is then decoded, as a stream, into the Blob the worker gets under the
   * file's own path.
   */
  async #file(
    file: FileEntry,
    piece: (part: { path: string; hash: string; compressed: number }) => Promise<ArrayBuffer>,
  ): Promise<Blob> {
    const parts = file.parts ?? [{ path: file.path, hash: file.hash, compressed: file.compressed }];
    const buffers = await Promise.all(parts.map((part) => piece(part)));
    const type = TYPES[extensionOf(file.path)] ?? "application/octet-stream";
    if (file.encoding === undefined) return new Blob(buffers, { type });
    const decoded = await decodeBlob(new Blob(buffers), file.encoding, type);
    if (decoded.size !== file.decoded)
      throw new Error(
        `${file.path} decodes to ${decoded.size} bytes, the manifest lists ${file.decoded}`,
      );
    return decoded;
  }

  /** Starts the `wanted` workers (the files are in `files`, by worker); the first start also makes the connection. */
  async #start(
    files: Record<string, Blob>[],
    placement: boolean[],
    wanted: number[],
  ): Promise<void> {
    // The page's sandbox settings stop changing with the first engine (D105).
    freezeSandbox();
    const variants = this.#variantsAt(this.#variant);
    const remote = this.#options.remote;
    const away = wanted.filter((i) => placement[i]);
    if (away.length > 0) {
      const names = away.map((i) => (this.manifest.workers[i] as { id: string }).id).join(", ");
      if (!remote)
        throw new PlaygroundError(
          "remote-unavailable",
          `the worker ${names} of ${this.manifest.name} runs only on a remote, and this playground uses none: name one with configure({ remotes }) and remote="<name>"`,
        );
      // Code goes to the remote only after the reader's consent (or the site's, `sandbox.consent`).
      if (!remote.allowed())
        throw new PlaygroundError(
          "remote-consent",
          `running ${this.manifest.name} sends the code to ${remote.host}: the reader has not agreed yet`,
        );
    }
    // The most a variant that runs here may do: eval, else WebAssembly, else neither. Over every
    // worker that runs here, whichever role starts: one frame serves the engine (D113).
    const here = variants.filter((v, i): v is Variant => v !== undefined && !placement[i]);
    const policy: Policy = here.some((v) => v.policy === "eval")
      ? "eval"
      : here.every((v) => v.policy === "plain")
        ? "plain"
        : "wasm";
    let launcher: Launcher | undefined;
    if (wanted.some((i) => !placement[i])) {
      if (this.#launcher && this.#launcherPolicy !== policy) this.#closeLauncher();
      if (!this.#launcher) {
        this.#launcher = await this.#options.launch(policy);
        this.#launcherPolicy = policy;
      }
      launcher = this.#launcher;
    }
    // The remote's code loads here, when a worker goes there: a page with no remote never has it.
    if (away.length > 0) this.#remoteLauncher ??= await (remote as EngineRemote).launcher();
    const launched = wanted.map((i) => {
      const w = this.manifest.workers[i] as Manifest["workers"][number];
      if (placement[i]) return (this.#remoteLauncher as Launcher).start(w.id, "", false, {});
      const v = variants[i] as Variant;
      return (launcher as Launcher).start(w.id, v.entry, v.module ?? false, files[i] ?? {});
    });
    wanted.forEach((i, k) => {
      this.#launched[i] = launched[k];
    });
    try {
      await Promise.all(launched.map((l) => l.ready));
    } catch (error) {
      for (const l of launched) l.stop();
      for (const i of wanted) this.#launched[i] = undefined;
      throw error;
    }
    for (const l of launched)
      l.onFailed((message) => void this.restart(`a worker failed: ${message}`));
    if (this.#router) await this.#join(wanted);
    else this.#connect();
    for (const i of wanted) {
      this.#ran.add(i);
      this.#refusals.delete(i);
    }
    this.#started = true;
  }

  /** A worker of the manifest as the router sees it. */
  #routed(i: number): RoutedWorker {
    const w = this.manifest.workers[i] as Manifest["workers"][number];
    return { id: w.id, serves: w.serves, channel: (this.#launched[i] as Launched).channel };
  }

  /**
   * The workers of a role that started after the others join the router: initialized with what
   * the page sent at `initialize`, then told the open documents (D113).
   */
  async #join(wanted: number[]): Promise<void> {
    const router = this.#router as Router;
    // The caller's own `initialize` is what the page said last: later workers and restarts get it.
    if (this.#joinWith !== undefined) this.#initialize = this.#joinWith;
    const workers = wanted.map((i) => this.#routed(i));
    for (const worker of workers) router.add(worker);
    try {
      for (const worker of workers) {
        await router.join(worker, this.#initialize, METHOD.initialize.limits.timeoutMs);
        for (const opened of this.#opened())
          router.sendTo([worker], notification(METHOD.didOpen.name, opened));
      }
    } catch (error) {
      for (const [k, worker] of workers.entries()) {
        router.drop(worker);
        this.#launched[wanted[k] as number]?.stop();
        this.#launched[wanted[k] as number] = undefined;
      }
      throw error;
    }
  }

  #closeLauncher(): void {
    this.#launcher?.close();
    this.#launcher = undefined;
    this.#launcherPolicy = undefined;
  }

  /** The open documents, as `didOpen` tells them. */
  #opened() {
    return [...this.#documents].map(([uri, doc]) => ({ textDocument: { uri, ...doc } }));
  }

  #connect(): void {
    this.#router?.close();
    const router = new Router(
      this.manifest.workers.flatMap((_, i) => (this.#launched[i] ? [this.#routed(i)] : [])),
    );
    router.onMalformed = (worker, reason) => this.onMalformed(`${worker}: ${reason}`);
    router.onMessage = (message, from) => this.#receive(message, from);
    this.#router = router;
  }

  /** A message from the workers: the peer's, or for the clients on `channel`. */
  #receive(message: Message, from?: Speaker): void {
    const clients = this.#listeners.size > 0;
    // A request the peer has no handler for is left to a client that may have one.
    const left = clients && isRequest(message) && !this.#peer.serves(message.method);
    if (isResponse(message) && message.id !== null) {
      clearTimeout(this.#watch.get(message.id));
      this.#watch.delete(message.id);
    }
    if (!left && this.#peer.receive(message, from) && !isNotification(message)) return;
    if (isResponse(message) && message.id !== null) {
      if (message.id === this.#initializeId && "result" in message) {
        this.#initializeId = undefined;
        this.#readFeatures(message.result);
      }
      this.#pending.delete(message.id);
    }
    if (clients) this.#listeners.emit(textOf(message));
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
          this.#initialize = message.params;
          this.#initializeId = message.id;
          this.#workerFeatures = [];
        }
        // Answered here, so it neither waits nor is watched.
        if (!this.#router)
          return this.#listeners.emit(
            JSON.stringify(failure(message.id, NOT_RUNNING, "not activated")),
          );
        this.#pending.add(message.id);
        if (row?.role !== "every") this.#guard(message.id, message.method);
      } else if (isNotification(message)) this.#track(rowOf(message.method), message.params);
      this.#router?.post(message);
    },
    subscribe: (h) => this.#listeners.add(h),
    unsubscribe: (h) => this.#listeners.delete(h),
  };

  /**
   * Tells every worker about a document's text and keeps the text, for a restart to open the
   * document with. `admit` gets the text they will hold before anything changes, and refuses it by
   * throwing: undefined where a change starts from a text nobody told.
   */
  sync<P>(row: Method<P>, params: P, admit?: (text: string | undefined) => void): void {
    this.#track(row as Method, params, admit);
    this.tell(row, params);
  }

  #track(
    row: Method | undefined,
    params: unknown,
    admit: (text: string | undefined) => void = () => {},
  ): void {
    const p = params as {
      textDocument?: { uri?: string; languageId?: string; version?: number; text?: string };
      contentChanges?: { text: string; range?: { start: Pos; end: Pos } }[];
    };
    const uri = p?.textDocument?.uri;
    if (typeof uri !== "string") return;
    const { languageId = this.manifest.languageId ?? this.manifest.id, version } =
      p.textDocument ?? {};
    if (row === METHOD.didOpen) {
      const text = p.textDocument?.text ?? "";
      admit(text);
      this.#documents.set(uri, { languageId, version: version ?? 0, text });
    } else if (row === METHOD.didChange) {
      const doc = this.#documents.get(uri);
      const changes = p.contentChanges ?? [];
      const known = doc !== undefined || changes.some((change) => !change.range);
      const text = known ? applyChanges(doc?.text ?? "", changes) : undefined;
      admit(text);
      if (!doc || text === undefined) return;
      doc.text = text;
      doc.version = version ?? doc.version + 1;
    } else if (row === METHOD.didClose) this.#documents.delete(uri);
  }

  /** The open documents' current text, as the workers last heard it. */
  text(uri: string): string | undefined {
    return this.#documents.get(uri)?.text;
  }

  /**
   * Restarts the workers (same variant, same files), and replays initialize and
   * the documents. Does nothing unless the engine is ready, or a restart
   * failed: a run then tries again.
   */
  async restart(reason: string): Promise<void> {
    const retry = this.#state.kind === "failed" && this.#started;
    if (this.#state.kind !== "ready" && !retry) return;
    this.#set({ kind: "restarting", reason });
    const done = this.#restart(reason);
    this.#restarting = done;
    await done;
    if (this.#restarting === done) this.#restarting = undefined;
  }

  /** Restarts the workers if they leave request `id` unanswered too long. */
  #guard(id: Id, method: string): void {
    const ms = this.#options.languageTimeoutMs ?? 60_000;
    this.#watch.set(
      id,
      setTimeout(() => {
        this.#watch.delete(id);
        if (this.#state.kind === "ready")
          void this.restart(`the language server did not answer ${method} within ${ms / 1000} s`);
      }, ms),
    );
  }

  /** Never rejects: a failure is the state `failed`. */
  async #restart(reason: string): Promise<void> {
    // The workers that ran start again; roles that never started stay so.
    const running = [...this.#ran].sort((a, b) => a - b);
    for (const l of this.#launched) l?.stop();
    this.#launched = [];
    this.#router?.close();
    this.#router = undefined;
    this.#peer.stop(new RpcError({ code: ErrorCodes.ContentModified, message: reason }));
    for (const id of this.#pending)
      this.#listeners.emit(JSON.stringify(failure(id, ErrorCodes.ContentModified, reason)));
    this.#pending.clear();
    for (const timer of this.#watch.values()) clearTimeout(timer);
    this.#watch.clear();
    const epoch = this.#epoch;
    try {
      const placement = this.#placement();
      await this.#start(
        await this.#fetch(this.#variant, placement, running, false),
        placement,
        running,
      );
      if (epoch !== this.#epoch) return this.close();
      if (this.#initialize !== undefined) {
        this.#readFeatures(
          await this.#peer.call(METHOD.initialize, this.#initialize as never).result,
        );
        this.#peer.tell(METHOD.initialized, {});
      }
      for (const opened of this.#opened()) this.#peer.tell(METHOD.didOpen, opened);
      this.#set({
        kind: "ready",
        variant: this.#variant,
        ...this.#fallbackFields(),
      });
    } catch (error) {
      for (const l of this.#launched) l?.stop();
      this.#failure = error;
      this.#set({ kind: "failed", reason: error instanceof Error ? error.message : String(error) });
    }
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
    return this.#run(METHOD.produce, run.value, { signal, timeoutMs, during });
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
    return this.#run(METHOD.action, params, { signal, timeoutMs, during });
  }

  /** Forgets every session in the workers. */
  async reset(): Promise<void> {
    // Only the outputs worker holds sessions; one that never started has none to forget.
    await this.call(METHOD.reset, undefined);
  }

  /** The host no longer shows items holding these refs. */
  release(refs: string[]): void {
    if (refs.length > 0) this.tell(METHOD.release, { refs });
  }

  /**
   * Sends a connection's request, whose parameters passed its row, and resolves with the checked
   * answer. A row that admits a run or a check starts its role's worker; one that admits nothing
   * does what it says it does while none runs. That one is sent before this returns, so it
   * follows the text told before it.
   */
  async call<P, R>(row: Method<P, R>, params: P, asking: Asking = {}): Promise<R> {
    const options = own(asking);
    if (row.admits === "run")
      return this.#run(row as never, params as never, options) as Promise<never>;
    if (row.admits === "check") {
      options.signal?.throwIfAborted();
      await this.#running(rolesOf(row as Method));
    } else if (!this.#serves(row as Method)) {
      if (row.idle === "skip") return null as R;
      throw new RpcError({ code: NOT_RUNNING, message: `${row.name}: no worker of its role runs` });
    }
    const { id, result } = this.#peer.call(row, params, options);
    if (row.role === "lsp") this.#guard(id, row.name);
    return result;
  }

  /** Sends a connection's notification; nothing while no worker of its role runs. */
  tell<P>(row: Method<P>, params: P): void {
    if (this.#serves(row as Method)) this.#peer.tell(row, params);
  }

  /** Serves a worker's method for `owner`, until it is taken back; it outlives the workers. */
  serve<P, R>(row: Method<P, R>, handler: Handler<P, R>, owner: Owner): Disposer {
    return this.#peer.serve(row, handler, owner);
  }

  /** The host features something serves now: what `initialize` may name. */
  hostFeatures(): string[] {
    return this.#peer.hostFeatures();
  }

  /** Sends the running workers `initialize` with `params`, then `initialized`; a restart says it again. */
  async initialize(
    params: Infer<typeof METHOD.initialize.params>,
    timeoutMs?: number,
  ): Promise<Infer<typeof METHOD.initialize.result>> {
    this.#initialize = params;
    this.#workerFeatures = [];
    if (!this.#router) throw new RpcError({ code: NOT_RUNNING, message: "not activated" });
    const answer = await this.#peer.call(METHOD.initialize, params, { timeoutMs }).result;
    this.#readFeatures(answer);
    this.#peer.tell(METHOD.initialized, {});
    return answer;
  }

  /** Whether the workers a message of `row` goes to run. */
  #serves(row: Method): boolean {
    return this.#router !== undefined && (row.role === "every" || this.#has(row.role));
  }

  /** Waits until the workers of `roles` are ready: after a restart in progress, or a first start. */
  async #running(roles: readonly Role[]): Promise<void> {
    await this.#restarting;
    if (this.#state.kind === "failed" && this.#started) await this.restart("a run after a failure");
    // The outputs worker may start after the language server did; a start is shared.
    await this.activate(roles);
    await this.#restarting;
    if (this.#state.kind !== "ready" || !this.#router) {
      const why = this.#state.kind === "failed" ? `: ${this.#state.reason}` : "";
      throw new Error(`the workers are not running${why}`);
    }
  }

  async #run<P extends { output: string }>(
    row: Method<P, ProduceResult>,
    params: P,
    options: Sending,
  ): Promise<ProduceResult> {
    const output = this.manifest.outputs.find((o) => o.id === params.output);
    if (!output) throw new Error(`no output ${params.output}`);
    let trigger: Trigger = "demand";
    if ((row as Method) === METHOD.produce) {
      const run = params as P & ProduceParams;
      // What the host sends must fit what the output declares (D84).
      const problem = checkRunInputs(output, run);
      if (problem) throw new PlaygroundError("protocol", problem, { output: output.id });
      trigger = run.trigger;
    }
    const timeoutMs = options.timeoutMs ?? defaultTimeout(output, trigger);
    options.signal?.throwIfAborted();
    await this.#running(rolesOf(row as Method));
    /** The step under way, if the worker names its steps (D57): the limit is then each step's. */
    let step: string | undefined;
    const sent = this.#peer.call(row, params, {
      ...options,
      timeoutMs,
      notified: (its, given) => {
        if (its !== METHOD.progress) return given;
        const progress = given as Infer<typeof METHOD.progress.params>;
        step = progress.step.slice(0, 200);
        sent.restart();
        return { ...progress, step };
      },
      stuck: () => void this.restart("an output timed out"),
    });
    try {
      const { status, items = [] } = await sent.result;
      return { status, items };
    } catch (error) {
      if (!(error instanceof Timeout) || step === undefined) throw error;
      throw new Timeout(`${step} took longer than ${timeoutMs} ms`, step, timeoutMs);
    }
  }

  /** Stops everything; the engine can be activated again. */
  close(): void {
    for (const timer of this.#watch.values()) clearTimeout(timer);
    this.#watch.clear();
    for (const l of this.#launched) l?.stop();
    this.#launched = [];
    this.#ran.clear();
    this.#refusals.clear();
    this.#router?.close();
    this.#closeLauncher();
    this.#remoteLauncher?.close();
    this.#remoteLauncher = undefined;
    this.#router = undefined;
    this.#peer.stop(new Error("the connection closed"));
    this.#activations.clear();
    this.#chain = Promise.resolve();
    this.#restarting = undefined;
    this.#started = false;
    // A later activation is a fresh start: its language client initialises and opens its documents.
    this.#initialize = undefined;
    this.#documents.clear();
    this.#pending.clear();
    this.#epoch++;
    this.#set({ kind: "idle" });
  }
}

const extensionOf = (path: string): string => path.slice(path.lastIndexOf(".") + 1);

const isEmptyList = (value: unknown): boolean => Array.isArray(value) && value.length === 0;
