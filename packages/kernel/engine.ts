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
 *
 * The class is the public object (D133). What it does is below, as functions over one record of the
 * engine's state (`engine/parts.ts`), each taking it first, as `me`.
 */

import { decodeBlob } from "../data/encoding.ts";
import type { Fallback } from "../data/snapshot.ts";
import { own } from "../protocol/freeze.ts";
import {
  type ActionParams,
  blobName,
  checkRunInputs,
  defaultTimeout,
  ErrorCodes,
  type FileEntry,
  failure,
  formatIssues,
  hostNegotiation,
  type Id,
  type Infer,
  type Item,
  isNotification,
  isRequest,
  isResponse,
  type Manifest,
  METHOD,
  type Message,
  type Method,
  notification,
  PlaygroundError,
  type Policy,
  type Probe,
  type ProduceParams,
  type ProduceResult,
  parseMessage,
  produceParams,
  ROLES,
  type Role,
  roleBytes,
  storedPieces,
  type Trigger,
  type Variant,
  validate,
  workerFeatures,
  workersFor,
} from "../protocol/index.ts";
import { featuresNamed } from "../protocol/outputs.ts";
import { applyChanges, type Position as Pos } from "../protocol/text.ts";
import { type Channel, Listeners, textOf } from "./channel.ts";
import { freezeSandbox } from "./config.ts";
import { type EngineParts, setState } from "./engine/parts.ts";
import { sha256 } from "./hash.ts";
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
import { missingProbes } from "./probes.ts";
import { type RoutedWorker, Router } from "./router.ts";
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

/** Which variant runs, and the files fetched so far. */
export class FilesState {
  variant!: number;
  fallback: string | undefined;
  /** Why the first variant is not the one in use, as data (D69). */
  fallbackInfo: Fallback | undefined;
  /** Each file fetched, by what is stored (D113): a file two workers list is one Blob. */
  readonly fileBlobs = new Map<string, Promise<Blob>>();
}

function fallbackFields(me: EngineParts): { fallback?: string; fallbackInfo?: Fallback } {
  return {
    ...(me.files.fallback ? { fallback: me.files.fallback } : {}),
    ...(me.files.fallbackInfo ? { fallbackInfo: me.files.fallbackInfo } : {}),
  };
}

/** How many variants the package offers (the most of any worker; one, for a package of remote workers only). */
function variantCount(me: EngineParts): number {
  return Math.max(1, ...me.engine.manifest.workers.map((w) => w.variants.length));
}

/** Each worker's variant at `index`; undefined for a worker with none, which runs only on a remote. */
function variantsAt(me: EngineParts, index: number): (Variant | undefined)[] {
  return me.engine.manifest.workers.map((w) => w.variants[Math.min(index, w.variants.length - 1)]);
}

/** The first index from `from` whose probes all pass; the last if none does. */
function chooseVariant(me: EngineParts, from: number): number {
  const missing = me.options.missing ?? ((p: readonly string[]) => missingProbes(p as never));
  for (let i = from; i < variantCount(me); i++) {
    const probes = variantsAt(me, i).flatMap((v) => v?.probes ?? []);
    if (missing(probes).length === 0) return i;
  }
  return variantCount(me) - 1;
}

function downloadOf(
  me: EngineParts,
  roles: readonly Role[],
): { variant: number; runtime: string; bytes: number } {
  const placement = placementOf(me);
  const variants = variantsAt(me, me.files.variant);
  const local = workersFor(me.engine.manifest, roles).flatMap((i) => {
    const v = variants[i];
    return v !== undefined && !placement[i] ? [v] : [];
  });
  return {
    variant: me.files.variant,
    runtime: local.length === 0 ? "remote" : local.map((v) => v.runtime).join("+"),
    bytes: roleBytes(me.engine.manifest, me.files.variant, roles, (i) => placement[i] === true)
      .bytes,
  };
}

/**
 * The files of the variant at `index` for the `wanted` workers that run here, `{}` for the
 * others (they run on the remote, which holds the package, or are not wanted). Each stored
 * piece is fetched once, by hash, whichever file or worker lists it, and a file already
 * fetched for another worker is not fetched again (D113).
 */
async function fetchFiles(
  me: EngineParts,
  index: number,
  placement: boolean[],
  wanted: number[],
  report: boolean,
): Promise<Record<string, Blob>[]> {
  const variants = variantsAt(me, index).map((v, i) =>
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
      if (!me.files.fileBlobs.has(k) && !todo.has(k)) todo.set(k, f);
    }
  const doFetch = me.options.fetch ?? ((url: URL) => fetch(url));
  // The pieces of the files still to fetch, each once.
  const pieces = new Map<string, Promise<ArrayBuffer>>();
  const sizes = new Map<string, number>();
  for (const f of todo.values())
    for (const piece of f.parts ?? [{ path: f.path, hash: f.hash, compressed: f.compressed }])
      sizes.set(piece.hash, piece.compressed);
  const total = [...sizes.values()].reduce((n, m) => n + m, 0);
  let loaded = 0;
  if (report && todo.size > 0) setState(me, { kind: "loading", loaded, total });
  const piece = (
    file: FileEntry,
    part: { path: string; hash: string; compressed: number },
  ): Promise<ArrayBuffer> => {
    let pending = pieces.get(part.hash);
    if (!pending) {
      pending = fetchPiece(me, doFetch, file, part).then((buffer) => {
        loaded += part.compressed;
        if (report) setState(me, { kind: "loading", loaded, total });
        return buffer;
      });
      pieces.set(part.hash, pending);
    }
    return pending;
  };
  for (const [k, file] of todo) {
    const made = fetchFile(file, (part) => piece(file, part));
    me.files.fileBlobs.set(k, made);
    made.catch(() => {
      if (me.files.fileBlobs.get(k) === made) me.files.fileBlobs.delete(k);
    });
  }
  return Promise.all(
    variants.map(async (variant) => {
      if (!variant) return {};
      const entries = await Promise.all(
        variant.files.map(
          async (file) => [file.path, await me.files.fileBlobs.get(key(file))] as const,
        ),
      );
      return Object.fromEntries(entries) as Record<string, Blob>;
    }),
  );
}

/** One stored piece, fetched and checked against the manifest's hash. */
async function fetchPiece(
  me: EngineParts,
  doFetch: (url: URL) => Promise<Response>,
  file: FileEntry,
  piece: { path: string; hash: string },
): Promise<ArrayBuffer> {
  const url = me.options.blobs
    ? new URL(blobName(piece.hash, file.path), me.options.blobs)
    : new URL(piece.path, me.options.base);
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
async function fetchFile(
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

/** Which workers go to the remote, and which of them it refused. */
export class PlacementState {
  /**
   * Which workers (by index in the manifest) go to the remote though they have a browser variant:
   * with `prefer: "remote"`, and once no browser variant runs here, every one whose roles the
   * remote takes (D125). A refusal clears only the workers of the start it ended.
   */
  away!: boolean[];
  /** Why each worker that runs only on the remote was refused there, until it runs. */
  readonly refusals = new Map<number, PlaygroundError>();
}

/**
 * Whether the remote takes each worker's roles (D125), in the manifest's order. A worker that
 * also serves a role it does not take stays: that role would leave too.
 */
function takenByRemote(me: EngineParts): boolean[] {
  const { roles = ROLES } = me.options.remote ?? {};
  return me.engine.manifest.workers.map((w) => w.serves.every((r) => roles.includes(r)));
}

/**
 * Where each worker runs now, in the manifest's order: `true` on the remote. A worker with no
 * variant always does; the others do while they are `away`.
 */
function placementOf(me: EngineParts): boolean[] {
  return me.engine.manifest.workers.map(
    (w, i) => w.variants.length === 0 || me.placement.away[i] === true,
  );
}

function remoteWorkers(me: EngineParts): string[] {
  const placement = placementOf(me);
  return me.engine.manifest.workers.filter((_, i) => placement[i]).map((w) => w.id);
}

/** The workers: their launchers, the router over them, and what starts and restarts them again. */
export class WorkersState {
  readonly listeners = new Listeners();
  launcher: Launcher | undefined;
  launcherPolicy: Policy | undefined;
  /** The launched workers, by their index in the manifest: those whose role started. */
  launched: (Launched | undefined)[] = [];
  /** The workers that ran since the engine was last closed: a restart starts these again. */
  readonly ran = new Set<number>();
  /** The remote's launcher, once a worker went there. */
  remoteLauncher: Launcher | undefined;
  router: Router | undefined;
  /** The activation of each set of roles, shared by every call for it. */
  readonly activations = new Map<string, Promise<void>>();
  /** The activations run one after another: they share the sandbox and the router. */
  chain: Promise<void> = Promise.resolve();
  /** The restart in progress: runs wait for it. */
  restarting: Promise<void> | undefined;
  /** Whether the workers ever ran: only then can a failed restart be retried. */
  started = false;
  initialize: unknown;
  /** The `initialize` params the activation in progress hands a joining worker (`activate`). */
  joinWith: unknown;
  /** The id of the `initialize` request, to know its answer (D84). */
  initializeId: Id | undefined;
  workerFeatures: string[] = [];
}

/** The worker's `initialize` answer: its features, if it named a valid list. */
function readFeatures(me: EngineParts, result: unknown): void {
  me.workers.workerFeatures = workerFeatures(result);
  const named = featuresNamed(result);
  if (named !== undefined && me.workers.workerFeatures.length === 0 && !isEmptyList(named))
    me.engine.onMalformed("initialize: features is not a list of distinct feature names");
}

/** Whether the workers `role` needs are running. */
function runsRole(me: EngineParts, role: Role): boolean {
  return workersFor(me.engine.manifest, [role]).every((i) => me.workers.launched[i] !== undefined);
}

async function activateRoles(me: EngineParts, roles: readonly Role[]): Promise<void> {
  await me.workers.restarting;
  /** The workers of this start that run only on the remote, once it refused them. */
  let refused: { workers: number[]; error: PlaygroundError } | undefined;
  for (;;) {
    // Nothing of this engine runs yet: a first start, with a state of its own and a variant to fall back from.
    const first = !me.workers.started;
    const placement = placementOf(me);
    const wanted = workersFor(me.engine.manifest, roles).filter(
      (i) => !me.workers.ran.has(i) && !refused?.workers.includes(i),
    );
    if (wanted.length === 0 && !first) return;
    // A file that does not come is no reason for another variant: that is for a worker that will not start.
    const files = await fetchFiles(me, me.files.variant, placement, wanted, first).catch(
      (error: unknown) => {
        if (first) return failStart(me, error);
        throw error;
      },
    );
    try {
      if (first) setState(me, { kind: "starting" });
      await startWorkers(me, files, placement, wanted);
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
        const here = wanted.filter((i) => me.engine.manifest.workers[i]?.variants.length);
        const only = wanted.filter((i) => !here.includes(i));
        if (error.code !== "remote-consent")
          for (const i of only) me.placement.refusals.set(i, error);
        if (error.code === "remote-consent" || here.length === 0) {
          if (first) return failStart(me, error);
          throw error;
        }
        if (only.length > 0) refused = { workers: only, error };
        if (here.some((i) => placement[i])) {
          for (const i of here) me.placement.away[i] = false;
          me.files.fallback = reason;
          me.files.fallbackInfo = { kind: "refused", error };
        }
        continue;
      }
      // A role that starts later fails on its own: what runs goes on.
      if (!first) throw error;
      if (me.files.variant + 1 >= variantCount(me)) {
        // No browser variant runs here: the remote is on offer for the roles it takes at the next
        // press, which asks first.
        if (me.options.remote) me.placement.away = takenByRemote(me);
        return failStart(me, error);
      }
      // Unavailable here: the next variant, for the rest of the page's life.
      me.files.fallback = reason;
      me.files.fallbackInfo = {
        kind: "refused",
        error:
          error instanceof PlaygroundError
            ? error
            : new PlaygroundError("worker-failed", reason, {}, { cause: error }),
      };
      me.files.variant = chooseVariant(me, me.files.variant + 1);
      continue;
    }
    if (first) setState(me, { kind: "ready", variant: me.files.variant, ...fallbackFields(me) });
    if (refused) throw refused.error;
    return;
  }
}

/** A first start failed: the state says so, and the caller gets the error. */
function failStart(me: EngineParts, error: unknown): never {
  me.failure = error;
  setState(me, { kind: "failed", reason: error instanceof Error ? error.message : String(error) });
  throw error;
}

/** Starts the `wanted` workers (the files are in `files`, by worker); the first start also makes the connection. */
async function startWorkers(
  me: EngineParts,
  files: Record<string, Blob>[],
  placement: boolean[],
  wanted: number[],
): Promise<void> {
  // The page's sandbox settings stop changing with the first engine (D105).
  freezeSandbox();
  const variants = variantsAt(me, me.files.variant);
  const remote = me.options.remote;
  const away = wanted.filter((i) => placement[i]);
  if (away.length > 0) {
    const names = away.map((i) => (me.engine.manifest.workers[i] as { id: string }).id).join(", ");
    if (!remote)
      throw new PlaygroundError(
        "remote-unavailable",
        `the worker ${names} of ${me.engine.manifest.name} runs only on a remote, and this playground uses none: name one with configure({ remotes }) and remote="<name>"`,
      );
    // Code goes to the remote only after the reader's consent (or the site's, `sandbox.consent`).
    if (!remote.allowed())
      throw new PlaygroundError(
        "remote-consent",
        `running ${me.engine.manifest.name} sends the code to ${remote.host}: the reader has not agreed yet`,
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
    if (me.workers.launcher && me.workers.launcherPolicy !== policy) closeLauncher(me);
    if (!me.workers.launcher) {
      me.workers.launcher = await me.options.launch(policy);
      me.workers.launcherPolicy = policy;
    }
    launcher = me.workers.launcher;
  }
  // The remote's code loads here, when a worker goes there: a page with no remote never has it.
  if (away.length > 0) me.workers.remoteLauncher ??= await (remote as EngineRemote).launcher();
  const launched = wanted.map((i) => {
    const w = me.engine.manifest.workers[i] as Manifest["workers"][number];
    if (placement[i]) return (me.workers.remoteLauncher as Launcher).start(w.id, "", false, {});
    const v = variants[i] as Variant;
    return (launcher as Launcher).start(w.id, v.entry, v.module ?? false, files[i] ?? {});
  });
  wanted.forEach((i, k) => {
    me.workers.launched[i] = launched[k];
  });
  try {
    await Promise.all(launched.map((l) => l.ready));
  } catch (error) {
    for (const l of launched) l.stop();
    for (const i of wanted) me.workers.launched[i] = undefined;
    throw error;
  }
  for (const l of launched)
    l.onFailed((message) => void me.engine.restart(`a worker failed: ${message}`));
  if (me.workers.router) await joinWorkers(me, wanted);
  else connectWorkers(me);
  for (const i of wanted) {
    me.workers.ran.add(i);
    me.placement.refusals.delete(i);
  }
  me.workers.started = true;
}

/** A worker of the manifest as the router sees it. */
function routed(me: EngineParts, i: number): RoutedWorker {
  const w = me.engine.manifest.workers[i] as Manifest["workers"][number];
  return { id: w.id, serves: w.serves, channel: (me.workers.launched[i] as Launched).channel };
}

/**
 * The workers of a role that started after the others join the router: initialized with what
 * the page sent at `initialize`, then told the open documents (D113).
 */
async function joinWorkers(me: EngineParts, wanted: number[]): Promise<void> {
  const router = me.workers.router as Router;
  // The caller's own `initialize` is what the page said last: later workers and restarts get it.
  if (me.workers.joinWith !== undefined) me.workers.initialize = me.workers.joinWith;
  const workers = wanted.map((i) => routed(me, i));
  for (const worker of workers) router.add(worker);
  try {
    for (const worker of workers) {
      await router.join(worker, me.workers.initialize, METHOD.initialize.limits.timeoutMs);
      for (const opened of openDocuments(me))
        router.sendTo([worker], notification(METHOD.didOpen.name, opened));
    }
  } catch (error) {
    for (const [k, worker] of workers.entries()) {
      router.drop(worker);
      me.workers.launched[wanted[k] as number]?.stop();
      me.workers.launched[wanted[k] as number] = undefined;
    }
    throw error;
  }
}

function closeLauncher(me: EngineParts): void {
  me.workers.launcher?.close();
  me.workers.launcher = undefined;
  me.workers.launcherPolicy = undefined;
}

function connectWorkers(me: EngineParts): void {
  me.workers.router?.close();
  const router = new Router(
    me.engine.manifest.workers.flatMap((_, i) => (me.workers.launched[i] ? [routed(me, i)] : [])),
  );
  router.onMalformed = (worker, reason) => me.engine.onMalformed(`${worker}: ${reason}`);
  router.onMessage = (message, from) => receive(me, message, from);
  me.workers.router = router;
}

/** A message from the workers: the peer's, or for the clients on `channel`. */
function receive(me: EngineParts, message: Message, from?: Speaker): void {
  const clients = me.workers.listeners.size > 0;
  // A request the peer has no handler for is left to a client that may have one.
  const left = clients && isRequest(message) && !me.peer.serves(message.method);
  if (isResponse(message) && message.id !== null) {
    clearTimeout(me.runs.watch.get(message.id));
    me.runs.watch.delete(message.id);
  }
  if (!left && me.peer.receive(message, from) && !isNotification(message)) return;
  if (isResponse(message) && message.id !== null) {
    if (message.id === me.workers.initializeId && "result" in message) {
      me.workers.initializeId = undefined;
      readFeatures(me, message.result);
    }
    me.runs.pending.delete(message.id);
  }
  if (clients) me.workers.listeners.emit(textOf(message));
}

/** Never rejects: a failure is the state `failed`. */
async function restartWorkers(me: EngineParts, reason: string): Promise<void> {
  // The workers that ran start again; roles that never started stay so.
  const running = [...me.workers.ran].sort((a, b) => a - b);
  for (const l of me.workers.launched) l?.stop();
  me.workers.launched = [];
  me.workers.router?.close();
  me.workers.router = undefined;
  me.peer.stop(new RpcError({ code: ErrorCodes.ContentModified, message: reason }));
  for (const id of me.runs.pending)
    me.workers.listeners.emit(JSON.stringify(failure(id, ErrorCodes.ContentModified, reason)));
  me.runs.pending.clear();
  for (const timer of me.runs.watch.values()) clearTimeout(timer);
  me.runs.watch.clear();
  const epoch = me.epoch;
  try {
    const placement = placementOf(me);
    await startWorkers(
      me,
      await fetchFiles(me, me.files.variant, placement, running, false),
      placement,
      running,
    );
    if (epoch !== me.epoch) return me.engine.close();
    if (me.workers.initialize !== undefined) {
      readFeatures(
        me,
        await me.peer.call(METHOD.initialize, me.workers.initialize as never).result,
      );
      me.peer.tell(METHOD.initialized, {});
    }
    for (const opened of openDocuments(me)) me.peer.tell(METHOD.didOpen, opened);
    setState(me, {
      kind: "ready",
      variant: me.files.variant,
      ...fallbackFields(me),
    });
  } catch (error) {
    for (const l of me.workers.launched) l?.stop();
    me.failure = error;
    setState(me, {
      kind: "failed",
      reason: error instanceof Error ? error.message : String(error),
    });
  }
}

async function initializeWorkers(
  me: EngineParts,
  params: Infer<typeof METHOD.initialize.params>,
  timeoutMs?: number,
): Promise<Infer<typeof METHOD.initialize.result>> {
  me.workers.initialize = params;
  me.workers.workerFeatures = [];
  if (!me.workers.router) throw new RpcError({ code: NOT_RUNNING, message: "not activated" });
  const answer = await me.peer.call(METHOD.initialize, params, { timeoutMs }).result;
  readFeatures(me, answer);
  me.peer.tell(METHOD.initialized, {});
  return answer;
}

/** Whether the workers a message of `row` goes to run. */
function serves(me: EngineParts, row: Method): boolean {
  return me.workers.router !== undefined && (row.role === "every" || runsRole(me, row.role));
}

function closeEngine(me: EngineParts): void {
  for (const timer of me.runs.watch.values()) clearTimeout(timer);
  me.runs.watch.clear();
  for (const l of me.workers.launched) l?.stop();
  me.workers.launched = [];
  me.workers.ran.clear();
  me.placement.refusals.clear();
  me.workers.router?.close();
  closeLauncher(me);
  me.workers.remoteLauncher?.close();
  me.workers.remoteLauncher = undefined;
  me.workers.router = undefined;
  me.peer.stop(new Error("the connection closed"));
  me.workers.activations.clear();
  me.workers.chain = Promise.resolve();
  me.workers.restarting = undefined;
  me.workers.started = false;
  // A later activation is a fresh start: its language client initialises and opens its documents.
  me.workers.initialize = undefined;
  me.documents.open.clear();
  me.runs.pending.clear();
  me.epoch++;
  setState(me, { kind: "idle" });
}

/** The documents the workers were told of. */
export class DocumentsState {
  readonly open = new Map<string, { languageId: string; version: number; text: string }>();
}

/** The open documents, as `didOpen` tells them. */
function openDocuments(me: EngineParts) {
  return [...me.documents.open].map(([uri, doc]) => ({ textDocument: { uri, ...doc } }));
}

function trackDocument(
  me: EngineParts,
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
  const { languageId = me.engine.manifest.languageId ?? me.engine.manifest.id, version } =
    p.textDocument ?? {};
  if (row === METHOD.didOpen) {
    const text = p.textDocument?.text ?? "";
    admit(text);
    me.documents.open.set(uri, { languageId, version: version ?? 0, text });
  } else if (row === METHOD.didChange) {
    const doc = me.documents.open.get(uri);
    const changes = p.contentChanges ?? [];
    const known = doc !== undefined || changes.some((change) => !change.range);
    const text = known ? applyChanges(doc?.text ?? "", changes) : undefined;
    admit(text);
    if (!doc || text === undefined) return;
    doc.text = text;
    doc.version = version ?? doc.version + 1;
  } else if (row === METHOD.didClose) me.documents.open.delete(uri);
}

/** The requests that came over `channel` and wait for an answer. */
export class RunsState {
  /** The requests in flight of the clients on `channel`, answered with an error if the workers restart. */
  readonly pending = new Set<Id>();
  /** The watchdog's timer for each of those requests (D50). */
  readonly watch = new Map<Id, ReturnType<typeof setTimeout>>();
}

/** Restarts the workers if they leave request `id` unanswered too long. */
function watchRequest(me: EngineParts, id: Id, method: string): void {
  const ms = me.options.languageTimeoutMs ?? 60_000;
  me.runs.watch.set(
    id,
    setTimeout(() => {
      me.runs.watch.delete(id);
      if (me.state.kind === "ready")
        void me.engine.restart(
          `the language server did not answer ${method} within ${ms / 1000} s`,
        );
    }, ms),
  );
}

async function callWorkers<P, R>(
  me: EngineParts,
  row: Method<P, R>,
  params: P,
  asking: Asking = {},
): Promise<R> {
  const options = own(asking);
  if (row.admits === "run")
    return runRequest(me, row as never, params as never, options) as Promise<never>;
  if (row.admits === "check") {
    options.signal?.throwIfAborted();
    await untilRunning(me, rolesOf(row as Method));
  } else if (!serves(me, row as Method)) {
    if (row.idle === "skip") return null as R;
    throw new RpcError({ code: NOT_RUNNING, message: `${row.name}: no worker of its role runs` });
  }
  const { id, result } = me.peer.call(row, params, options);
  if (row.role === "lsp") watchRequest(me, id, row.name);
  return result;
}

/** Waits until the workers of `roles` are ready: after a restart in progress, or a first start. */
async function untilRunning(me: EngineParts, roles: readonly Role[]): Promise<void> {
  await me.workers.restarting;
  if (me.state.kind === "failed" && me.workers.started)
    await me.engine.restart("a run after a failure");
  // The outputs worker may start after the language server did; a start is shared.
  await me.engine.activate(roles);
  await me.workers.restarting;
  if (me.state.kind !== "ready" || !me.workers.router) {
    const why = me.state.kind === "failed" ? `: ${me.state.reason}` : "";
    throw new Error(`the workers are not running${why}`);
  }
}

async function runRequest<P extends { output: string }>(
  me: EngineParts,
  row: Method<P, ProduceResult>,
  params: P,
  options: Sending,
): Promise<ProduceResult> {
  const output = me.engine.manifest.outputs.find((o) => o.id === params.output);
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
  await untilRunning(me, rolesOf(row as Method));
  /** The step under way, if the worker names its steps (D57): the limit is then each step's. */
  let step: string | undefined;
  const sent = me.peer.call(row, params, {
    ...options,
    timeoutMs,
    notified: (its, given) => {
      if (its !== METHOD.progress) return given;
      const progress = given as Infer<typeof METHOD.progress.params>;
      step = progress.step.slice(0, 200);
      sent.restart();
      return { ...progress, step };
    },
    stuck: () => void me.engine.restart("an output timed out"),
  });
  try {
    const { status, items = [] } = await sent.result;
    return { status, items };
  } catch (error) {
    if (!(error instanceof Timeout) || step === undefined) throw error;
    throw new Timeout(`${step} took longer than ${timeoutMs} ms`, step, timeoutMs);
  }
}

export class Engine {
  readonly #m: EngineParts;
  readonly manifest: Manifest;

  /** What the kernel itself says to the workers and hears from them; it outlives a restart. */
  readonly #peer = new Peer({
    send: (message) => this.#m.workers.router?.post(message),
    negotiated: () => this.negotiated,
    malformed: (reason) => this.onMalformed(reason),
  });

  /** Reasons the engine could not use something a worker said. */
  onMalformed: (reason: string) => void = () => {};

  constructor(options: EngineOptions) {
    this.manifest = options.manifest;
    const me: EngineParts = {
      engine: this,
      options,
      peer: this.#peer,
      state: { kind: "idle" },
      stateListeners: new Set(),
      failure: undefined,
      epoch: 0,
      files: new FilesState(),
      placement: new PlacementState(),
      workers: new WorkersState(),
      documents: new DocumentsState(),
      runs: new RunsState(),
    };
    this.#m = me;
    me.placement.away = takenByRemote(me).map(
      (taken) => taken && options.remote?.prefer === "remote",
    );
    me.files.variant = chooseVariant(me, 0);
    if (me.files.variant > 0) {
      const probes = variantsAt(me, 0).flatMap((v) => v?.probes ?? []);
      const missing = (options.missing ?? ((p: readonly string[]) => missingProbes(p as never)))(
        probes,
      );
      if (missing.length > 0)
        me.files.fallbackInfo = { kind: "missing", probes: [...missing] as Probe[] };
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
    return remoteWorkers(this.#m);
  }

  /** The remote this engine may use, if the site named one for it. */
  get remote(): { name: string; host: string } | undefined {
    const remote = this.#m.options.remote;
    return remote ? { name: remote.name, host: remote.host } : undefined;
  }

  /** A worker waits on the remote for room, with this many places ahead (D93). */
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
    return downloadOf(this.#m, roles);
  }

  /**
   * Why the engine failed, as the error it threw; while it is ready, why the remote refused the
   * workers that run only there.
   */
  get failure(): unknown {
    if (this.#m.state.kind === "failed") return this.#m.failure;
    return this.#m.placement.refusals.values().next().value;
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
    let activation = this.#m.workers.activations.get(key);
    if (!activation) {
      const run = this.#m.workers.chain.then(async () => {
        this.#m.workers.joinWith = options.initialize;
        try {
          await activateRoles(this.#m, roles);
        } finally {
          this.#m.workers.joinWith = undefined;
        }
      });
      this.#m.workers.chain = run.catch(() => {});
      activation = run.catch((error: unknown) => {
        this.#m.workers.activations.delete(key);
        throw error;
      });
      this.#m.workers.activations.set(key, activation);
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
          this.#m.workers.workerFeatures = [];
        }
        // Answered here, so it neither waits nor is watched.
        if (!this.#m.workers.router)
          return this.#m.workers.listeners.emit(
            JSON.stringify(failure(message.id, NOT_RUNNING, "not activated")),
          );
        this.#m.runs.pending.add(message.id);
        if (row?.role !== "every") watchRequest(this.#m, message.id, message.method);
      } else if (isNotification(message))
        trackDocument(this.#m, rowOf(message.method), message.params);
      this.#m.workers.router?.post(message);
    },
    subscribe: (h) => this.#m.workers.listeners.add(h),
    unsubscribe: (h) => this.#m.workers.listeners.delete(h),
  };

  /**
   * Tells every worker about a document's text and keeps the text, for a restart to open the
   * document with. `admit` gets the text they will hold before anything changes, and refuses it by
   * throwing: undefined where a change starts from a text nobody told.
   */
  sync<P>(row: Method<P>, params: P, admit?: (text: string | undefined) => void): void {
    trackDocument(this.#m, row as Method, params, admit);
    this.tell(row, params);
  }

  /** The open documents' current text, as the workers last heard it. */
  text(uri: string): string | undefined {
    return this.#m.documents.open.get(uri)?.text;
  }

  /**
   * Restarts the workers (same variant, same files), and replays initialize and
   * the documents. Does nothing unless the engine is ready, or a restart
   * failed: a run then tries again.
   */
  async restart(reason: string): Promise<void> {
    const retry = this.#m.state.kind === "failed" && this.#m.workers.started;
    if (this.#m.state.kind !== "ready" && !retry) return;
    setState(this.#m, { kind: "restarting", reason });
    const done = restartWorkers(this.#m, reason);
    this.#m.workers.restarting = done;
    await done;
    if (this.#m.workers.restarting === done) this.#m.workers.restarting = undefined;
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
    return runRequest(this.#m, METHOD.produce, run.value, { signal, timeoutMs, during });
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
    return runRequest(this.#m, METHOD.action, params, { signal, timeoutMs, during });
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
  call<P, R>(row: Method<P, R>, params: P, asking: Asking = {}): Promise<R> {
    return callWorkers(this.#m, row, params, asking);
  }

  /** Sends a connection's notification; nothing while no worker of its role runs. */
  tell<P>(row: Method<P>, params: P): void {
    if (serves(this.#m, row as Method)) this.#m.peer.tell(row, params);
  }

  /** Serves a worker's method for `owner`, until it is taken back; it outlives the workers. */
  serve<P, R>(row: Method<P, R>, handler: Handler<P, R>, owner: Owner): Disposer {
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

  /** Stops everything; the engine can be activated again. */
  close(): void {
    closeEngine(this.#m);
  }
}

const extensionOf = (path: string): string => path.slice(path.lastIndexOf(".") + 1);

const isEmptyList = (value: unknown): boolean => Array.isArray(value) && value.length === 0;
