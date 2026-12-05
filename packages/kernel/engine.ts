/**
 * One language's engine on a page (docs/plan.md D5, D8; docs/protocol.md §3–§4):
 * shared by every playground of that language.
 *
 * - **Variant.** The first index whose probes all pass, for every worker
 *   (a worker with fewer variants keeps its last). If a worker turns out
 *   unavailable while starting, the next index, for the rest of the page.
 * - **Activation.** Fetches the variant's files from the package, checks
 *   each sha256, and starts the workers in one sandbox (`Launcher`): the
 *   `eval` frame if any variant needs it, else the `wasm` one.
 * - **Placement (D93).** Each worker runs in the sandbox or on the site's
 *   remote, by the worker: one with no variant runs only on the remote; with
 *   `prefer: "remote"` every worker tries it first and a browser variant takes
 *   over if the remote refuses; with `prefer: "local"` a package no browser
 *   variant runs on is offered the remote at the next start. A worker goes to the
 *   remote only when `allowed()` says the reader (or the site) consented.
 * - **Connection.** `channel` is one JSON-RPC connection over the workers
 *   (`Router`), for the editor's LSP client. The engine keeps the
 *   `initialize` request and every open document's text from what passes
 *   through it, so that it can restart the workers and replay both.
 * - **Language-server watchdog** (D50). An editor request the workers leave
 *   unanswered for `languageTimeoutMs` (60 s) restarts them: a check that
 *   never ends (a macro, a splice, a slow document) would otherwise hold the
 *   editor until the page reloads.
 * - **Outputs.** `produce` and `action` stream items, time out (cancel, wait
 *   250 ms, restart), and fail with `Timeout` when they do. A worker that
 *   announces its steps (`playground/progress`, D57) is timed per step. The editor's
 *   `LSPClient` batches document changes: `await flush(client)` (./lsp.ts)
 *   before `produce`, so the worker has the text the reader sees.
 */
import {
  blobName,
  checkItem,
  checkRunInputs,
  defaultTimeout,
  ErrorCodes,
  failure,
  formatIssues,
  hostNegotiation,
  type Id,
  isNotification,
  isRequest,
  isResponse,
  type Item,
  type Manifest,
  METHODS,
  type ActionParams,
  type Fallback,
  PlaygroundError,
  type ProduceParams,
  parseMessage,
  type Policy,
  type Probe,
  type ProduceResult,
  produceParams,
  type Trigger,
  type Variant,
  validate,
  workerFeatures,
} from "../protocol/index.ts";
import { applyChanges, type Position as Pos } from "../protocol/text.ts";
import { type Channel, Listeners } from "./channel.ts";
import { freezeSandbox } from "./config.ts";
import { sha256 } from "./hash.ts";
import { decodeBlob } from "../core/encoding.ts";
import { streamedItems } from "../core/items.ts";
import { missingProbes } from "./probes.ts";
import { Router } from "./router.ts";
import { Client, RpcError, Timeout } from "./rpc.ts";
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

/** The editor requests the watchdog leaves alone: the engine times them itself. */
const UNWATCHED = new Set(["initialize", "shutdown"]);

/** How long a restarted worker may take to answer the replayed `initialize`. */
const RESTART_TIMEOUT_MS = 120_000;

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
  #launched: Launched[] = [];
  /** The remote's launcher, once a worker went there. */
  #remoteLauncher: Launcher | undefined;
  /** Every worker goes to the remote: `prefer: "remote"`, or a package no browser variant runs on. */
  #remoteAll: boolean;
  #router: Router | undefined;
  #client: Client | undefined;
  #files = new Map<string, Record<string, Blob>[]>();
  #activating: Promise<void> | undefined;
  /** The restart in progress: runs wait for it. */
  #restarting: Promise<void> | undefined;
  /** Whether the workers ever ran: only then can a failed restart be retried. */
  #started = false;
  /** Counts `close()`s: a restart that began before one stops itself. */
  #epoch = 0;
  #initialize: unknown;
  /** The id of the `initialize` request, to know its answer (D84). */
  #initializeId: Id | undefined;
  #workerFeatures: string[] = [];
  /** What made the engine fail last, as thrown: a `PlaygroundError` where the cause was known. */
  #failure: unknown;
  readonly #documents = new Map<string, { languageId: string; version: number; text: string }>();
  /** The editor's requests in flight, answered with an error if the workers restart. */
  readonly #pending = new Set<Id>();
  /** The watchdog's timer for each of those requests (D50). */
  readonly #watch = new Map<Id, ReturnType<typeof setTimeout>>();
  readonly #items = new Map<Id, (items: Item[]) => void>();
  /** A step of each request in flight begins: its timer starts again (D57). */
  readonly #steps = new Map<Id, (step: string) => void>();
  /** Reasons the engine could not use something a worker said. */
  onMalformed: (reason: string) => void = () => {};

  constructor(options: EngineOptions) {
    this.#options = options;
    this.manifest = options.manifest;
    this.#remoteAll = options.remote?.prefer === "remote";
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
    const named = (
      result as { capabilities?: { experimental?: { playground?: { features?: unknown } } } } | null
    )?.capabilities?.experimental?.playground?.features;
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
   * Where each worker runs now, in the manifest's order: `true` on the remote. A worker with no
   * variant always does; the others do while `#remoteAll` holds.
   */
  #placement(): boolean[] {
    return this.manifest.workers.map((w) => w.variants.length === 0 || this.#remoteAll);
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

  /** The variant the reader would get, and its download in bytes (compressed): the workers that run here only. */
  get download(): { variant: number; runtime: string; bytes: number } {
    const placement = this.#placement();
    const local = this.#variantsAt(this.#variant).filter(
      (v, i): v is Variant => v !== undefined && !placement[i],
    );
    return {
      variant: this.#variant,
      runtime: local.length === 0 ? "remote" : local.map((v) => v.runtime).join("+"),
      bytes: local.reduce((n, v) => n + v.files.reduce((m, f) => m + f.compressed, 0), 0),
    };
  }

  /** Why the engine failed, as the error it threw. */
  get failure(): unknown {
    return this.#failure;
  }

  /** Downloads and starts the workers; safe to call again (it shares the first call). */
  activate(): Promise<void> {
    this.#activating ??= this.#activate().catch((error: unknown) => {
      this.#activating = undefined;
      this.#failure = error;
      this.#set({ kind: "failed", reason: error instanceof Error ? error.message : String(error) });
      throw error;
    });
    return this.#activating;
  }

  async #activate(): Promise<void> {
    for (;;) {
      const placement = this.#placement();
      const files = await this.#fetch(this.#variant, placement);
      try {
        this.#set({ kind: "starting" });
        await this.#start(files, placement);
        this.#set({
          kind: "ready",
          variant: this.#variant,
          ...this.#fallbackFields(),
        });
        return;
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        if (error instanceof PlaygroundError && error.code.startsWith("remote-")) {
          // The remote said no (maintenance, no room, a build it lacks) or went away. Where every
          // worker has a browser variant, those take over for the rest of the page's life.
          const only = this.manifest.workers.some((w) => w.variants.length === 0);
          if (error.code === "remote-consent" || !this.#remoteAll || only) throw error;
          this.#remoteAll = false;
          this.#fallback = reason;
          this.#fallbackInfo = { kind: "refused", error };
          continue;
        }
        if (this.#variant + 1 >= this.#count) {
          // No browser variant runs here: the remote is on offer at the next press, which asks first.
          if (this.#options.remote && !this.#remoteAll) this.#remoteAll = true;
          throw error;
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
      }
    }
  }

  /**
   * The files of the variant at `index` for the workers that run here, `{}` for the others (they
   * run on the remote, which holds the package).
   */
  async #fetch(index: number, placement: boolean[]): Promise<Record<string, Blob>[]> {
    const key = `${index}:${placement.map((p) => (p ? "r" : "l")).join("")}`;
    const cached = this.#files.get(key);
    if (cached) return cached;
    const variants = this.#variantsAt(index).map((v, i) => (placement[i] ? undefined : v));
    const total = variants.reduce(
      (n, v) => n + (v?.files.reduce((m, f) => m + f.compressed, 0) ?? 0),
      0,
    );
    if (total === 0 && variants.every((v) => v === undefined))
      return this.#files
        .set(
          key,
          variants.map(() => ({})),
        )
        .get(key) as Record<string, Blob>[];
    let loaded = 0;
    this.#set({ kind: "loading", loaded, total });
    const doFetch = this.#options.fetch ?? ((url: URL) => fetch(url));
    const result = await Promise.all(
      variants.map(async (variant) => {
        if (!variant) return {};
        const entries = await Promise.all(
          variant.files.map(async (file) => {
            // A file stored in parts: each part checked against the manifest, then
            // one Blob of them all, with no joined copy (Haskell's is 128 MiB). The
            // whole needs no hash of its own here: its parts' come from the same
            // manifest, and the conformance kit checks the whole at build time.
            // An encoded file is then decoded, as a stream, into the Blob the
            // worker gets under the file's own path.
            const pieces = file.parts ?? [
              { path: file.path, hash: file.hash, compressed: file.compressed },
            ];
            const buffers = await Promise.all(
              pieces.map(async (piece) => {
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
                loaded += piece.compressed;
                this.#set({ kind: "loading", loaded, total });
                return part;
              }),
            );
            const extension = file.path.slice(file.path.lastIndexOf(".") + 1);
            const type = TYPES[extension] ?? "application/octet-stream";
            if (file.encoding === undefined)
              return [file.path, new Blob(buffers, { type })] as const;
            const decoded = await decodeBlob(new Blob(buffers), file.encoding, type);
            if (decoded.size !== file.decoded)
              throw new Error(
                `${file.path} decodes to ${decoded.size} bytes, the manifest lists ${file.decoded}`,
              );
            return [file.path, decoded] as const;
          }),
        );
        return Object.fromEntries(entries);
      }),
    );
    this.#files.set(key, result);
    return result;
  }

  async #start(files: Record<string, Blob>[], placement: boolean[]): Promise<void> {
    // The page's sandbox settings stop changing with the first engine (D105).
    freezeSandbox();
    const variants = this.#variantsAt(this.#variant);
    const remote = this.#options.remote;
    if (placement.some(Boolean)) {
      const names = this.manifest.workers
        .filter((_, i) => placement[i])
        .map((w) => w.id)
        .join(", ");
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
    // The most a variant that runs here may do: eval, else WebAssembly, else neither.
    const here = variants.filter((v, i): v is Variant => v !== undefined && !placement[i]);
    const policy: Policy = here.some((v) => v.policy === "eval")
      ? "eval"
      : here.every((v) => v.policy === "plain")
        ? "plain"
        : "wasm";
    let launcher: Launcher | undefined;
    if (here.length > 0) {
      if (this.#launcher && this.#launcherPolicy !== policy) this.#closeLauncher();
      if (!this.#launcher) {
        this.#launcher = await this.#options.launch(policy);
        this.#launcherPolicy = policy;
      }
      launcher = this.#launcher;
    }
    // The remote's code loads here, when a worker goes there: a page with no remote never has it.
    if (placement.some(Boolean)) this.#remoteLauncher ??= await (remote as EngineRemote).launcher();
    const launched = this.manifest.workers.map((w, i) => {
      if (placement[i]) return (this.#remoteLauncher as Launcher).start(w.id, "", false, {});
      const v = variants[i] as Variant;
      return (launcher as Launcher).start(w.id, v.entry, v.module ?? false, files[i] ?? {});
    });
    this.#launched = launched;
    try {
      await Promise.all(launched.map((l) => l.ready));
    } catch (error) {
      for (const l of launched) l.stop();
      throw error;
    }
    for (const l of launched)
      l.onFailed((message) => void this.restart(`a worker failed: ${message}`));
    this.#connect();
    this.#started = true;
  }

  #closeLauncher(): void {
    this.#launcher?.close();
    this.#launcher = undefined;
    this.#launcherPolicy = undefined;
  }

  #connect(): void {
    this.#router?.close();
    this.#client?.close();
    const router = new Router(
      this.manifest.workers.map((w, i) => ({
        id: w.id,
        serves: w.serves,
        channel: (this.#launched[i] as Launched).channel,
      })),
    );
    router.onMalformed = (worker, reason) => this.onMalformed(`${worker}: ${reason}`);
    router.subscribe(this.#fromWorkers);
    this.#router = router;
    const client = new Client(router, { idPrefix: "pg-", answersRequests: false });
    client.onMalformed = this.onMalformed;
    client.onNotification(METHODS.items, (params) => {
      const streamed = streamedItems(params);
      if (!streamed) return this.onMalformed(`${METHODS.items}: expected { request, items }`);
      this.#items.get(streamed.request)?.(this.#validItems(streamed.items));
    });
    client.onNotification(METHODS.progress, (params) => {
      const { request, step } = (params ?? {}) as { request?: unknown; step?: unknown };
      if ((typeof request !== "number" && typeof request !== "string") || typeof step !== "string")
        return this.onMalformed(`${METHODS.progress}: expected { request, step }`);
      this.#steps.get(request)?.(step.slice(0, 200));
    });
    this.#client = client;
  }

  #validItems(raw: unknown[]): Item[] {
    const items: Item[] = [];
    for (const r of raw) {
      const item = checkItem(r);
      if (typeof item === "string") this.onMalformed(`an item: ${item}`);
      else items.push(item);
    }
    return items;
  }

  /** Messages from the workers to the editor: answers end a pending request. */
  #fromWorkers = (text: string): void => {
    const message = parseMessage(text);
    if (message instanceof Error) return;
    if (isResponse(message) && message.id !== null) {
      if (typeof message.id === "string" && message.id.startsWith("pg-")) return;
      if (message.id === this.#initializeId && "result" in message) {
        this.#initializeId = undefined;
        this.#readFeatures(message.result);
      }
      this.#pending.delete(message.id);
      clearTimeout(this.#watch.get(message.id));
      this.#watch.delete(message.id);
    }
    this.#listeners.emit(text);
  };

  /** The editor's connection: LSP (and anything else) to the workers. */
  readonly channel: Channel = {
    send: (text) => {
      const message = parseMessage(text);
      if (message instanceof Error) return;
      if (isRequest(message)) {
        if (message.method === "initialize") {
          this.#initialize = message.params;
          this.#initializeId = message.id;
          this.#workerFeatures = [];
        }
        this.#pending.add(message.id);
        if (!UNWATCHED.has(message.method)) this.#guard(message.id, message.method);
      } else if (isNotification(message)) this.#track(message.method, message.params);
      if (!this.#router) {
        if (isRequest(message))
          this.#listeners.emit(
            JSON.stringify(failure(message.id, ErrorCodes.ServerNotInitialized, "not activated")),
          );
        return;
      }
      this.#router.send(text);
    },
    subscribe: (h) => this.#listeners.add(h),
    unsubscribe: (h) => this.#listeners.delete(h),
  };

  #track(method: string, params: unknown): void {
    const p = params as {
      textDocument?: { uri?: string; languageId?: string; version?: number; text?: string };
      contentChanges?: { text: string; range?: { start: Pos; end: Pos } }[];
    };
    const uri = p?.textDocument?.uri;
    if (typeof uri !== "string") return;
    if (method === "textDocument/didOpen")
      this.#documents.set(uri, {
        languageId: p.textDocument?.languageId ?? this.manifest.languageId ?? this.manifest.id,
        version: p.textDocument?.version ?? 0,
        text: p.textDocument?.text ?? "",
      });
    else if (method === "textDocument/didChange") {
      const doc = this.#documents.get(uri);
      if (doc) {
        doc.text = applyChanges(doc.text, p.contentChanges ?? []);
        doc.version = p.textDocument?.version ?? doc.version + 1;
      }
    } else if (method === "textDocument/didClose") this.#documents.delete(uri);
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
        if (this.#pending.has(id) && this.#state.kind === "ready")
          void this.restart(`the language server did not answer ${method} within ${ms / 1000} s`);
      }, ms),
    );
  }

  /** Never rejects: a failure is the state `failed`. */
  async #restart(reason: string): Promise<void> {
    for (const l of this.#launched) l.stop();
    this.#router?.close();
    this.#client?.close(reason);
    this.#router = undefined;
    for (const id of this.#pending)
      this.#listeners.emit(JSON.stringify(failure(id, ErrorCodes.ContentModified, reason)));
    this.#pending.clear();
    for (const timer of this.#watch.values()) clearTimeout(timer);
    this.#watch.clear();
    const epoch = this.#epoch;
    try {
      const placement = this.#placement();
      await this.#start(await this.#fetch(this.#variant, placement), placement);
      if (epoch !== this.#epoch) return this.close();
      const client = this.#client as Client;
      if (this.#initialize !== undefined) {
        const answer = await client.request("initialize", this.#initialize, {
          timeoutMs: RESTART_TIMEOUT_MS,
        }).result;
        this.#readFeatures(answer);
        client.notify("initialized", {});
      }
      for (const [uri, doc] of this.#documents)
        client.notify("textDocument/didOpen", {
          textDocument: { uri, languageId: doc.languageId, version: doc.version, text: doc.text },
        });
      this.#set({
        kind: "ready",
        variant: this.#variant,
        ...this.#fallbackFields(),
      });
    } catch (error) {
      for (const l of this.#launched) l.stop();
      this.#set({ kind: "failed", reason: error instanceof Error ? error.message : String(error) });
    }
  }

  /**
   * Produces an output for a document, streaming items to `onItems` as they
   * come; resolves with the final result (its items included). Rejects with
   * `Timeout` after a restart, `RpcError` if the worker refused.
   */
  produce(
    params: ProduceParams,
    onItems: (items: Item[]) => void = () => {},
    signal?: AbortSignal,
    limits: RunLimits = {},
  ): Promise<ProduceResult> {
    return this.#run(METHODS.produce, params, params.trigger, onItems, signal, limits);
  }

  /** A button an item offered. */
  action(
    params: ActionParams,
    onItems: (items: Item[]) => void = () => {},
    signal?: AbortSignal,
    limits: RunLimits = {},
  ): Promise<ProduceResult> {
    return this.#run(METHODS.action, params, "demand", onItems, signal, limits);
  }

  /** Forgets every session in the workers. */
  async reset(): Promise<void> {
    await this.#client?.request(METHODS.reset).result;
  }

  /** The host no longer shows items holding these refs. */
  release(refs: string[]): void {
    if (refs.length > 0) this.#client?.notify(METHODS.release, { refs });
  }

  /** The client of workers that are ready: after a restart in progress, or a first start. */
  async #running(): Promise<Client> {
    await this.#restarting;
    if (this.#state.kind === "failed" && this.#started) await this.restart("a run after a failure");
    if (this.#state.kind !== "ready" && this.#state.kind !== "restarting") await this.activate();
    await this.#restarting;
    const client = this.#client;
    if (this.#state.kind !== "ready" || !client) {
      const why = this.#state.kind === "failed" ? `: ${this.#state.reason}` : "";
      throw new Error(`the workers are not running${why}`);
    }
    return client;
  }

  async #run(
    method: string,
    params: { output: string },
    trigger: Trigger,
    onItems: (items: Item[]) => void,
    signal?: AbortSignal,
    limits: RunLimits = {},
  ): Promise<ProduceResult> {
    const output = this.manifest.outputs.find((o) => o.id === params.output);
    if (!output) throw new Error(`no output ${params.output}`);
    // What the host sends must fit what the output declares and the protocol's limits (D84).
    if (method === METHODS.produce) {
      const checked = validate(produceParams, params);
      const problem = checked.ok
        ? checkRunInputs(output, params as ProduceParams)
        : formatIssues(checked.issues);
      if (problem) throw new PlaygroundError("protocol", problem, { output: output.id });
    }
    const timeoutMs = limits.timeoutMs ?? defaultTimeout(output, trigger);
    signal?.throwIfAborted();
    const client = await this.#running();
    const pending = client.request<unknown>(method, params);
    this.#items.set(pending.id, onItems);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let grace: ReturnType<typeof setTimeout> | undefined;
    /** The step under way, if the worker names its steps (D57). */
    let step: string | undefined;
    const onAbort = () => pending.cancel();
    signal?.addEventListener("abort", onAbort, { once: true });
    const timedOut = new Promise<never>((_, reject) => {
      // The limit applies to the request, or to each step the worker announces.
      const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          this.#steps.delete(pending.id);
          pending.cancel();
          grace = setTimeout(() => {
            reject(
              new Timeout(`${step ?? method} took longer than ${timeoutMs} ms`, step, timeoutMs),
            );
            void this.restart("an output timed out");
          }, 250);
        }, timeoutMs);
      };
      this.#steps.set(pending.id, (next) => {
        step = next;
        limits.onStep?.(next);
        arm();
      });
      arm();
    });
    try {
      const result = await Promise.race([pending.result, timedOut]);
      if (typeof result !== "object" || result === null)
        throw new Error(`${method}: the worker answered with ${JSON.stringify(result)}`);
      const { status, items } = result as { status?: unknown; items?: unknown };
      return {
        status: status === "error" ? "error" : "ok",
        items: this.#validItems(Array.isArray(items) ? items : []),
      };
    } catch (error) {
      if (
        error instanceof RpcError &&
        error.code === ErrorCodes.RequestCancelled &&
        signal?.aborted
      )
        throw new DOMException("cancelled", "AbortError");
      throw error;
    } finally {
      clearTimeout(timer);
      clearTimeout(grace);
      signal?.removeEventListener("abort", onAbort);
      this.#items.delete(pending.id);
      this.#steps.delete(pending.id);
    }
  }

  /** Stops everything; the engine can be activated again. */
  close(): void {
    for (const timer of this.#watch.values()) clearTimeout(timer);
    this.#watch.clear();
    for (const l of this.#launched) l.stop();
    this.#router?.close();
    this.#client?.close();
    this.#closeLauncher();
    this.#remoteLauncher?.close();
    this.#remoteLauncher = undefined;
    this.#router = undefined;
    this.#client = undefined;
    this.#activating = undefined;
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

const isEmptyList = (value: unknown): boolean => Array.isArray(value) && value.length === 0;
