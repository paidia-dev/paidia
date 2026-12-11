/**
 * An engine's workers (docs/plan.md D93, D105, D113): started by role, joined to the others,
 * initialized, restarted and stopped.
 *
 * - **Activation, by role (D113).** `activate(roles)` fetches the files of the workers
 *   those roles need (`outputs`: Run and the other outputs; `lsp`: the editor's server), checks
 *   each sha256, and starts them in one sandbox (`Launcher`): the `eval` frame if any variant
 *   needs it, else the `wasm` one. A file two workers list is fetched once, by hash. A role
 *   that starts later joins the router (`Router.join`): it is initialized with the page's
 *   `initialize` and sent the open documents, and the engine's state stays `ready`.
 * - **What a start holds to.** `startWorkers` freezes the page's sandbox settings (D105), and
 *   places no worker on a remote unless `allowed()` says so, whoever asks (D93).
 */

import {
  ErrorCodes,
  failure,
  type Id,
  type Infer,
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
  type Role,
  type Variant,
  workerFeatures,
  workersFor,
} from "../../protocol/index.ts";
import { featuresNamed } from "../../protocol/outputs.ts";
import { Listeners, textOf } from "../channel.ts";
import { freezeSandbox } from "../config.ts";
import type { EngineRemote } from "../engine.ts";
import { RpcError, type Speaker } from "../peer.ts";
import { type RoutedWorker, Router } from "../router.ts";
import type { Launched, Launcher } from "../sandbox.ts";
import { openDocuments } from "./documents.ts";
import { chooseVariant, fallbackFields, fetchFiles, variantCount, variantsAt } from "./files.ts";
import { type EngineParts, setState } from "./parts.ts";
import { placementOf, takenByRemote } from "./placement.ts";

/** The code of an error that says no worker runs for this. */
export const NOT_RUNNING = ErrorCodes.ServerNotInitialized;

const isEmptyList = (value: unknown): boolean => Array.isArray(value) && value.length === 0;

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

export async function activateRoles(me: EngineParts, roles: readonly Role[]): Promise<void> {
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
export async function restartWorkers(me: EngineParts, reason: string): Promise<void> {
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

export async function initializeWorkers(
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
export function serves(me: EngineParts, row: Method): boolean {
  return me.workers.router !== undefined && (row.role === "every" || runsRole(me, row.role));
}

export function closeEngine(me: EngineParts): void {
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
