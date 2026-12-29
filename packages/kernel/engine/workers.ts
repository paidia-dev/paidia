/**
 * An engine's workers (docs/plan.md D93, D105, D113, D160): started by role, joined to the
 * others, initialized, restarted and stopped.
 *
 * - **The variant, judged once (D160).** The engine's first start detects what the variants
 *   require and chooses again with it, before anything is fetched (`judgeVariants`). A restart
 *   runs the same variant; only a variant unavailable at the first start moves to the next.
 * - **Activation, by role (D113).** `activate(roles)` fetches the files of the workers
 *   those roles need (`outputs`: Run and the other outputs; `lsp`: the editor's server), checks
 *   each sha256, and starts them in one sandbox (`Launcher`): the `eval` frame if any variant
 *   needs it, else the `wasm` one. A file two workers list is fetched once, by hash. A role
 *   that starts later joins the router (`Router.join`): it is initialized with the page's
 *   `initialize` and sent the open documents, and the engine's state stays `ready`.
 * - **A start ends with its generation** (`generation.ts`): a restart or `close()` stops its workers
 *   and ends each of its waits. A role that was starting begins again after the restart.
 * - **A worker that fails is restarted at once** (D147), and the restart replays `initialize` and
 *   the documents before anything else reaches the new workers; so are workers that leave a
 *   request unanswered past its watchdog (`runs.ts`). Each counts as a fault, and after
 *   `FAILURES_BEFORE_PAUSE` faults with no `STAYED_UP_MS` of running between them the workers are
 *   not restarted: the engine is `failed`, and the next run or activation starts it again. A restart
 *   that the reader's Stop caused is no fault (D180), nor one that holds back the text which the
 *   worker did not come out of, or crashed at (D208, D233, `stuck.ts`): it does not happen again by
 *   itself. A crash is one all the same where it could: the worker asked for an edit, or none got through
 *   a text yet (`workerFailed`). Nor is it one that a remote ended a worker nobody used (D240): that one is not
 *   started again until the reader is back (`asleep.ts`).
 * - **A fault has its own code** (D226). A run that its workers stopped under ends with what a remote
 *   or a worker said as it ended: the remote's error, or the worker's words (`worker-failed`, the one
 *   code whose message a reader is shown as a program's words). One that the frame or the router stopped for
 *   what it sent is a crash as well (D240), and ends them with `output-too-long`, unless a run that was stopped still went on:
 *   then it is the restart of D180. What the kernel itself says has the code of what happened: `timeout` for whose limit was
 *   over, `engine-restarted` for a run that another's limit ended, `cancelled`.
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
  PlaygroundError,
  type PlaygroundErrorCode,
  type Policy,
  type Role,
  type Variant,
  type WorkerFeature,
  variantsAt,
  workerFeatures,
  workersFor,
} from "../../protocol/index.ts";
import { member } from "../../protocol/freeze.ts";
import { featuresNamed } from "../../protocol/outputs.ts";
import type { CloseWord } from "../../protocol/remote.ts";
import { Listeners, textOf } from "../channel.ts";
import { logOnce } from "../../data/log-once.ts";
import { until } from "../../data/until.ts";
import { freezeSandbox } from "../config.ts";
import type { EngineRemote } from "../engine.ts";
import type * as AtRemote from "../launch-remote.ts";
import type { Speaker } from "../peer.ts";
import type { AgainState } from "./again.ts";
import { FrameWatch, frameGone, starting } from "./alive.ts";
import { asTimeout, RpcError } from "./rows.ts";
import { checks, type RoutedWorker, Router } from "../router.ts";
import type { Launched, Launcher } from "../sandbox.ts";
import { fallbackFields, fetchFiles, stopUnpacking } from "./files.ts";
import { Generation, Restarted, Stopped } from "./generation.ts";
import { lazyFiles } from "./lazy.ts";
import { type EngineParts, setState } from "./parts.ts";
import { detectUnmet, frameWanted, needsNewer, reasonOf } from "./judge.ts";
import {
  chooseVariant,
  fallbackOf,
  missingHere,
  placementOf,
  wantsWasm,
  takenByRemote,
} from "./placement.ts";
import { requirementFacts } from "./requirements.ts";
import { startGoes } from "./starts.ts";
import { blameCrash, replay } from "./stuck.ts";

/** The code of an error that says no worker runs for this. */
export const NOT_RUNNING = ErrorCodes.ServerNotInitialized;

/**
 * How many faults of running workers, with no `STAYED_UP_MS` of running between them, end the
 * restarts (D147): one can be a program the reader ran, two a press again; a third is a worker
 * that dies at each start, or at each text it is given.
 */
export const FAILURES_BEFORE_PAUSE = 3;

/**
 * How long the workers must run after they got ready for the count of their faults to start again
 * at zero, in ms (D147). Longer than the language server's watchdog (60 s), so that a request that
 * hangs after each replay counts as a loop does.
 */
export const STAYED_UP_MS = 120_000;

/**
 * How long a worker in the browser has to say it started, in ms (D147): a backstop against a
 * worker that never does, not a budget, so it is long enough for the slowest real start (a
 * compiler of hundreds of MB on a slow phone). The page's limit, which no worker or manifest
 * changes. A worker on a remote has the remote's (`REMOTE_START_MS`).
 */
export const WORKER_START_MS = 300_000;

/** The feature of a variant that reads an interrupt word in an isolated frame (D165). */
const INTERRUPT: WorkerFeature = "interrupt";

const isEmptyList = (value: unknown): boolean => Array.isArray(value) && value.length === 0;

/** The chunk of the remote's launcher, which holds what the engine does only for workers there: `launcher()` loaded it. */
const AT_REMOTE = { load: () => import("../launch-remote.ts") };

/** The workers: their launchers, the router over them, and what starts and restarts them again. */
export class WorkersState {
  readonly listeners = new Listeners();
  launcher: Launcher | undefined;
  launcherPolicy: Policy | undefined;
  /** Whether its frame is isolated (D160). */
  launcherIsolated = false;
  /** Whether it still lives (D231); none for a launcher that cannot be asked. */
  watch: FrameWatch | undefined;
  /** The workers that run together now, and the router over them: another one after each restart and `close()`. */
  generation = new Generation();
  /** The workers that ran since the engine was last closed: a restart starts these again, or asks the remote to. */
  readonly ran = new Set<number>();
  /** The remote's launcher, once a worker went there. */
  remoteLauncher: Launcher | undefined;
  /** What the engine does only for workers on a remote (`again.ts`, `asleep.ts`): undefined until one goes there. */
  atRemote: typeof AtRemote | undefined;
  /** Whether the page asks the remote once more by itself, and when (D226). */
  readonly again: AgainState = { seconds: undefined, spent: false, stop: undefined };
  /** The activation under way of each set of roles, shared by every call for it. */
  readonly activations = new Map<string, Promise<void>>();
  /** Those of the remote's that ended because nobody used them (D240, `asleep.ts`). */
  readonly asleep = new Set<number>();
  /** While the one that checks the texts starts again for a reader who is back: the editor's questions wait for it. */
  waking: Promise<void> | undefined;
  /** The workers that the reader's runs and edits went to, since each last started on the remote (D240). */
  readonly used = new Set<number>();
  /** The restart in progress: activations wait for it. */
  restarting: Promise<void> | undefined;
  /** Whether the workers ever ran: only then can a failed restart be retried. */
  started = false;
  /** The faults since the workers last stayed up `STAYED_UP_MS`: too many end the restarts (D147). */
  failures = 0;
  /** Whether a worker of this engine that checks the texts ever got through one, or answered a run itself (D233). */
  proved = false;
  /** When the workers last got ready (`performance.now()`); undefined while they start or restart. */
  readySince: number | undefined;
  initialize: unknown;
  /** The limit the page gave its `initialize`, which a restart's replay keeps (D147). */
  initializeTimeoutMs: number | undefined;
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
  const { launched } = me.workers.generation;
  return workersFor(me.engine.manifest, [role]).every((i) => launched[i] !== undefined);
}

/** Resolves once the workers of `roles` run; `initialize` is for those that join others. */
export async function activateRoles(
  me: EngineParts,
  roles: readonly Role[],
  initialize?: unknown,
): Promise<void> {
  const { workers } = me;
  const needed = workersFor(me.engine.manifest, roles);
  // Somebody asks for a worker that waits for the remote: it is asked now, and may be again after.
  if (!needed.every((i) => workers.generation.running.has(i))) {
    me.workers.atRemote?.noneAgain(me);
    workers.again.spent = false;
  }
  await bringRoles(me, needed, initialize);
}

/** `activateRoles`'s work, for the `needed` workers. */
export async function bringRoles(
  me: EngineParts,
  needed: readonly number[],
  initialize?: unknown,
): Promise<void> {
  const { workers } = me;
  for (;;) {
    // The last restart failed: whoever asks for the workers has it tried again, or hears why not.
    if (me.state.kind === "failed" && workers.started)
      void me.engine.restart("a start after a failure");
    const mine = workers.generation;
    try {
      if (workers.restarting) await until(mine.signal, workers.restarting);
      // Nobody who needs only what runs waits for the start of another role.
      if (workers.started && needed.every((i) => mine.running.has(i))) return;
      return await mine.inTurn(() => startRoles(me, mine, needed, initialize));
    } catch (error) {
      // A restart came first: what it did not start again begins among its workers.
      if (!(error instanceof Restarted)) throw error;
    }
  }
}

/** Starts those of the `needed` workers that do not run: the engine's first start, or a role's later one. */
async function startRoles(
  me: EngineParts,
  mine: Generation,
  needed: readonly number[],
  initialize: unknown,
): Promise<void> {
  // Nothing of this engine runs yet: a first start, with a state of its own and a variant to fall back from.
  const first = !me.workers.started;
  const asked = needed.filter((i) => !mine.running.has(i));
  if (asked.length === 0 && !first) return;
  const refused = me.placement.refusals.size;
  const refusal = await startEach(me, mine, asked, first ? "first" : "late", initialize);
  if (first) me.workers.readySince = performance.now();
  // Ready already, and said again once a refusal is gone: every playground of the engine showed it.
  if (first || me.placement.refusals.size < refused)
    setState(me, { kind: "ready", variant: me.files.variant, ...fallbackFields(me) });
  if (refusal) throw refusal;
}

/**
 * Starts the `asked` workers and judges each one that the remote refuses: one with a browser
 * variant runs here, one with none is left out. Resolves once the others run, with the refusal if
 * one was left out; rejects if none runs. `start` is the engine's first start, a role that starts
 * later (the engine is ready and stays so), or a restart. Once its generation ends, it changes
 * nothing more and rejects with the reason. A worker it left ready and that does not run is stopped
 * when it rejects.
 */
async function startEach(
  me: EngineParts,
  mine: Generation,
  asked: readonly number[],
  start: "first" | "late" | "restart",
  initialize?: unknown,
): Promise<PlaygroundError | undefined> {
  const tried = tryEach(me, mine, asked, start, initialize);
  startGoes(me.engine, tried);
  const slept = asked.some((i) => me.workers.asleep.has(i));
  try {
    return await tried;
  } catch (error) {
    for (const i of asked) if (!mine.running.has(i)) mine.drop(i);
    throw error;
  } finally {
    if (slept) me.workers.atRemote?.restChanged(me);
  }
}

/** `startEach`'s tries: each one after a refusal starts what is left. */
async function tryEach(
  me: EngineParts,
  mine: Generation,
  asked: readonly number[],
  start: "first" | "late" | "restart",
  initialize?: unknown,
): Promise<PlaygroundError | undefined> {
  const first = start === "first";
  /** The workers of this start that run only on the remote, once it refused them. */
  let refused: { workers: number[]; error: PlaygroundError } | undefined;
  if (first && !me.placement.detected) await judgeVariants(me, mine);
  for (;;) {
    const placement = placementOf(me.engine.manifest, me.placement.away);
    const wanted = asked.filter((i) => !refused?.workers.includes(i));
    // No variant runs here, and the remote takes none of these workers: nothing is fetched or started.
    const { noVariant } = me.files;
    if (
      noVariant &&
      wanted.some((i) => !placement[i] && me.engine.manifest.workers[i]?.variants.length)
    ) {
      if (first) return failStart(me, noVariant);
      throw noVariant;
    }
    // The state says what loads: a first start's files, or those of a worker that a restart finds
    // refused and brings here. The files that were here are kept, so most restarts load none.
    const told = start !== "late";
    // A file that does not come is no reason for another variant: that is for a worker that will not start,
    // or a frame that this page cannot open, which a file that is unpacked in one finds first.
    const files = await until(
      mine.signal,
      fetchFiles(me, me.files.variant, placement, wanted, told),
    ).catch((error: unknown) => {
      mine.signal.throwIfAborted();
      if (error instanceof PlaygroundError && NO_FRAME.includes(error.code)) return error;
      if (first) return failStart(me, error);
      throw error;
    });
    mine.signal.throwIfAborted();
    try {
      if (files instanceof PlaygroundError) throw files;
      if (first || (told && me.state.kind === "loading")) setState(me, { kind: "starting" });
      await startWorkers(me, mine, files, placement, wanted, initialize);
    } catch (error) {
      mine.signal.throwIfAborted();
      const reason = error instanceof Error ? error.message : String(error);
      if (isRemoteError(error) && wanted.some((i) => placement[i])) {
        // The remote said no (maintenance, no room, a build it lacks) or went away. Of this
        // start's workers, those with a browser variant run here, for the rest of the page's life,
        // and one that has none fails alone; no worker of another start moves (D93, D113, D125).
        const here = wanted.filter((i) => me.engine.manifest.workers[i]?.variants.length);
        const only = wanted.filter((i) => !here.includes(i));
        if (error.code !== "remote-consent")
          for (const i of only) {
            me.placement.refusals.set(i, error);
            me.workers.asleep.delete(i);
          }
        // With no variant that runs here (D160), the remote's answer is why nothing runs.
        if (error.code === "remote-consent" || here.length === 0 || me.files.noVariant) {
          if (first) return failStart(me, error);
          throw error;
        }
        if (only.length > 0) refused = { workers: only, error };
        if (here.some((i) => placement[i])) {
          for (const i of here) me.placement.away[i] = false;
          me.files.fallbackInfo = { kind: "refused", error };
        }
        continue;
      }
      // A role that starts later fails on its own: what runs goes on.
      if (!first) throw error;
      // A file or a frame document that did not come, or a frame that went, whoever's program it was
      // (D231): that says nothing of the variant, which the next start tries again (D247).
      if (error instanceof PlaygroundError && PASSING.includes(error.code))
        return failStart(me, error);
      const next =
        me.options.variant === undefined
          ? chooseVariant(
              me.engine.manifest,
              me.files.variant + 1,
              me.options.missing ?? missingHere,
              me.placement.unmet,
            )
          : undefined;
      if (next?.index === undefined) {
        // No browser variant runs here: the remote is on offer for the roles it takes at the next
        // press, which asks first.
        if (me.options.remote)
          me.placement.away = takenByRemote(me.engine.manifest, me.options.remote);
        return failStart(me, error);
      }
      // Unavailable here: the next variant, for the rest of the page's life. A worker that would not
      // start said why in its own words (`unstarted`); anything else that has no code is not a worker's.
      const unavailable =
        error instanceof PlaygroundError
          ? error
          : new PlaygroundError("protocol", reason, {}, { cause: error });
      me.files.fallbackInfo = { kind: "refused", error: unavailable };
      me.files.skipped.push(
        { index: me.files.variant, kind: "refused", error: unavailable },
        ...next.skipped,
      );
      me.files.variant = next.index;
      continue;
    }
    mine.signal.throwIfAborted();
    return refused?.error;
  }
}

/**
 * At the engine's first start, once for its life (D160): what the variants require is detected,
 * and the variant chosen again with it, from the first, before anything is fetched. With none that
 * runs here, the site's remote takes the workers it can, as a variant would (at the reader's
 * consent), and a worker it does not take cannot start: `no-variant`. A variant the caller named
 * (`options.variant`) is judged on nothing.
 */
async function judgeVariants(me: EngineParts, mine: Generation): Promise<void> {
  const { engine, options } = me;
  if (options.variant !== undefined) {
    me.placement.detected = true;
    return;
  }
  const unmet = await until(
    mine.signal,
    detectUnmet(engine.manifest, requirementFacts(options), options.requirements),
  );
  mine.signal.throwIfAborted();
  me.placement.unmet = unmet;
  me.placement.detected = true;
  const choice = chooseVariant(engine.manifest, 0, options.missing ?? missingHere, unmet);
  me.files.skipped = [...choice.skipped];
  me.files.fallbackInfo = fallbackOf(choice);
  if (choice.index !== undefined) {
    me.files.variant = choice.index;
    return;
  }
  if (options.remote) me.placement.away = takenByRemote(engine.manifest, options.remote);
  // Some modes of a browser turn it off.
  if (unmet.noWebAssembly && choice.skipped.some((s) => wantsWasm(engine.manifest, s))) {
    me.files.noVariant = new PlaygroundError(
      "no-webassembly",
      `${engine.manifest.name} needs WebAssembly, which this browser does not have or has turned off`,
    );
    return;
  }
  const requires = [
    ...new Set(choice.skipped.flatMap((s) => (s.kind === "unmet" ? s.requires : []))),
  ];
  const reasons = choice.skipped.map((s) => reasonOf(s, unmet));
  const { name } = engine.manifest;
  const newer = needsNewer(choice.skipped, unmet) ? `${name} needs a newer Paidia: ` : "";
  me.files.noVariant = new PlaygroundError(
    "no-variant",
    `${newer}no variant of ${name} runs here (${reasons.join("; ")}), and no remote takes its workers`,
    { requires },
  );
}

/**
 * What says nothing of the variant whose start failed with it. `frame-headers` and `frame-policy` are not
 * among them: they come from how the site is set up and stay so for the life of the page, and on some
 * pages only one variant has a frame that opens, as where a site isolates a page whole. So the next one is
 * tried, though where no frame opens at all that downloads another engine for nothing.
 */
const PASSING: readonly PlaygroundErrorCode[] = [
  "network",
  "file-not-found",
  "integrity",
  "frame-blocked",
  "frame-silent",
  "engine-restarted",
];

/** Of the others, those that say that this page opens no frame of the kind that the variant needs. */
const NO_FRAME: readonly PlaygroundErrorCode[] = [
  "frame-headers",
  "frame-policy",
  "sandbox-mismatch",
];

/** An error of the site's remote: it refused, went away, or waits for the reader's consent. */
export function isRemoteError(error: unknown): error is PlaygroundError {
  return error instanceof PlaygroundError && error.code.startsWith("remote-");
}

/** A first start failed: the state says so, and the caller gets the error. */
function failStart(me: EngineParts, error: unknown): never {
  closeLauncher(me);
  me.failure = error;
  setState(me, { kind: "failed", reason: error instanceof Error ? error.message : String(error) });
  throw error;
}

/** Resolves once `keep` has the launcher. One that comes after the end of `mine` serves nobody, and is closed. */
function opened(
  mine: Generation,
  opening: Promise<Launcher>,
  keep: (launcher: Launcher) => void,
): Promise<void> {
  const kept = opening.then((l) => (mine.signal.aborted ? l.close() : keep(l)));
  return until(mine.signal, kept);
}

/** Starts the `wanted` workers (the files are in `files`, by worker); the first start also makes the connection. */
async function startWorkers(
  me: EngineParts,
  mine: Generation,
  files: Record<string, Blob>[],
  placement: boolean[],
  wanted: number[],
  initialize: unknown,
): Promise<void> {
  // The page's sandbox settings stop changing with the first engine (D105).
  freezeSandbox();
  const variants = variantsAt(me.engine.manifest, me.files.variant);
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
  const { policy, isolated } = frameWanted(
    me.engine.manifest,
    me.files.variant,
    placement,
    me.options.requirements,
  );
  if (wanted.some((i) => !placement[i])) {
    const same = me.workers.launcherPolicy === policy && me.workers.launcherIsolated === isolated;
    if (me.workers.launcher && !same) {
      // The frame goes, and a worker of this start that waits in it with it.
      for (const i of wanted) if (!placement[i]) mine.drop(i);
      closeLauncher(me);
    }
    if (!me.workers.launcher)
      await opened(mine, me.options.launch(policy, isolated), (launcher) => {
        me.workers.launcher = launcher;
        me.workers.launcherPolicy = policy;
        me.workers.launcherIsolated = isolated;
        if (launcher.alive)
          me.workers.watch = new FrameWatch(
            launcher.alive,
            (fault) => frameLost(me, fault),
            launcher,
          );
      });
  }
  // The remote's code loads here, when a worker goes there: a page with no remote never has it.
  if (away.length > 0) {
    if (!me.workers.remoteLauncher)
      await opened(mine, (remote as EngineRemote).launcher(), (launcher) => {
        me.workers.remoteLauncher = launcher;
      });
    me.workers.atRemote ??= await until(mine.signal, AT_REMOTE.load());
  }
  mine.signal.throwIfAborted();
  const watch = wanted.some((i) => !placement[i]) ? me.workers.watch : undefined;
  // A worker that an earlier try of this start left ready (the remote refused another) is kept.
  for (const i of wanted) {
    if (mine.launched[i]) continue;
    const w = me.engine.manifest.workers[i] as Manifest["workers"][number];
    if (placement[i]) {
      me.workers.used.delete(i);
      mine.launched[i] = (me.workers.remoteLauncher as Launcher).start(w.id, "", false, {});
      mine.remote.add(i);
      continue;
    }
    const v = variants[i] as Variant;
    const lazy = lazyFiles(me, mine, i);
    mine.launched[i] = (me.workers.launcher as Launcher).start(
      w.id,
      v.entry,
      v.module ?? false,
      files[i] ?? {},
      {
        ...(isolated && v.features?.includes(INTERRUPT) ? { interrupt: true } : {}),
        ...(lazy ? { lazy } : {}),
      },
    );
  }
  if (wanted.some((i) => me.workers.asleep.has(i))) me.workers.atRemote?.restChanged(me);
  const launched = wanted.map((i) => mine.launched[i] as Launched);
  const ready = launched.map((l, k) => {
    const i = wanted[k] as number;
    return placement[i]
      ? l.ready
      : inTime(mine, l.ready, (me.engine.manifest.workers[i] as { id: string }).id);
  });
  const readies = await until(mine.signal, starting(watch, Promise.allSettled(ready))).catch(
    (error: unknown) => {
      for (const i of wanted) mine.drop(i);
      throw error;
    },
  );
  const refused = wanted.filter((_, k) => readies[k]?.status === "rejected");
  if (refused.length > 0) {
    const errors = refused.map((i) =>
      unstarted(me, i, (readies[wanted.indexOf(i)] as PromiseRejectedResult).reason),
    );
    // The remote refused its own workers alone: those that run here are kept for the next try of
    // this start, which starts no worker twice (D147).
    const remoteOnly = refused.every((i, n) => placement[i] && isRemoteError(errors[n]));
    for (const i of remoteOnly ? refused : wanted) mine.drop(i);
    throw errors[0];
  }
  try {
    // One that fails while it joins fails its own start; one that runs restarts them all.
    const failed = new Promise<never>((_, reject) => {
      for (const [k, l] of launched.entries()) {
        const i = wanted[k] as number;
        let over = false;
        const end = (message: string, error?: Error) => {
          // Its first failure ends it: what it throws until it is stopped is no other.
          if (over) return;
          over = true;
          // A remote's error says what its close said; a worker here has its own words (`worker-failed`).
          const fault =
            error instanceof PlaygroundError
              ? error
              : crashed(me, i, "failed", `a worker failed: ${message}`, error);
          if (fault.code === "output-too-long") say(me, i, "was stopped", fault, message);
          if (mine.running.has(i)) workerFailed(me, mine, i, fault);
          else reject(fault);
        };
        l.onFailed(end);
        mine.fail[i] = (why) => end(why.message, why);
      }
    });
    failed.catch(() => {});
    if (mine.router) await starting(watch, joinWorkers(me, mine, wanted, failed, initialize));
    else connectWorkers(me, mine);
    mine.signal.throwIfAborted();
  } catch (error) {
    for (const i of wanted) mine.drop(i);
    throw error;
  }
  for (const i of wanted) {
    mine.running.add(i);
    me.workers.ran.add(i);
    me.placement.refusals.delete(i);
    me.workers.asleep.delete(i);
  }
  // The remote took a worker: the page has its own attempt again. No worker is missing: none is to come.
  if (away.length > 0) me.workers.again.spent = false;
  if (missing(me).length === 0) me.workers.atRemote?.noneAgain(me);
  me.workers.started = true;
}

/** The workers that ran and do not now, though nobody left them asleep. */
const missing = ({ workers: { ran, asleep, generation } }: EngineParts): number[] =>
  [...ran].filter((i) => !generation.running.has(i) && !asleep.has(i));

/**
 * Why a worker did not start: what its launcher says by a code (a remote's refusal, a limit), else the
 * worker's own words as it would not start, which are `worker-failed` as a crash's are (D226).
 */
function unstarted(me: EngineParts, i: number, error: unknown): PlaygroundError {
  if (error instanceof PlaygroundError) {
    if (error.code === "output-too-long") say(me, i, "was stopped", error, error.message);
    return error;
  }
  const words = error instanceof Error ? error.message : String(error);
  return crashed(me, i, "did not start", words, error);
}

/**
 * The fault of the worker `i` that crashed, or did not start, in its own words, `message`: a reader may be
 * shown them. Its stack is for the console, which gets it here, once for each crash (D233).
 */
function crashed(
  me: EngineParts,
  i: number,
  how: "failed" | "did not start",
  message: string,
  cause: unknown,
): PlaygroundError {
  const fault = new PlaygroundError("worker-failed", message, {}, { cause });
  say(me, i, how, fault, (cause instanceof Error && cause.stack) || message);
  return fault;
}

/** Tells the console what became of the worker `i`, once for each `fault`. */
function say(me: EngineParts, i: number, what: string, fault: Error, why: string): void {
  const { name, workers } = me.engine.manifest;
  logOnce(fault, `paidia: ${name}: its worker ${workers[i]?.id} ${what}: ${why}`);
}

/**
 * `ready`, or a `timeout` once `WORKER_START_MS` passed without it: a worker that never says
 * it started does not hold its role's start for good.
 */
function inTime(mine: Generation, ready: Promise<void>, id: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new PlaygroundError(
            "timeout",
            `the worker ${id} did not start within ${WORKER_START_MS / 1000} s`,
            { ms: WORKER_START_MS },
          ),
        ),
      WORKER_START_MS,
    );
  });
  const stop = () => clearTimeout(timer);
  mine.signal.addEventListener("abort", stop, { once: true });
  return Promise.race([ready, late]).finally(() => {
    stop();
    mine.signal.removeEventListener("abort", stop);
  });
}

/** A worker of the manifest as the router sees it. */
function routed(me: EngineParts, mine: Generation, i: number): RoutedWorker {
  const w = me.engine.manifest.workers[i] as Manifest["workers"][number];
  const { channel, bound, interrupt, canvas, onTooLong } = mine.launched[i] as Launched;
  return {
    id: w.id,
    serves: w.serves,
    ...(mine.remote.has(i) ? { remote: true } : {}),
    channel,
    ...(bound ? { bound } : {}),
    ...(interrupt ? { interrupt } : {}),
    ...(canvas ? { canvas } : {}),
    ...(onTooLong ? { onTooLong } : {}),
    fail: (why) => mine.fail[i]?.(why),
  };
}

/**
 * The workers of a role that started after the others join the router: initialized with what
 * the page sent at `initialize`, then told the open documents (D113).
 */
async function joinWorkers(
  me: EngineParts,
  mine: Generation,
  wanted: number[],
  failed: Promise<never>,
  initialize: unknown,
): Promise<void> {
  const router = mine.router as Router;
  // The caller's own `initialize` is what the page said last: later workers and restarts get it.
  if (initialize !== undefined) me.workers.initialize = initialize;
  const workers = wanted.map((i) => routed(me, mine, i));
  for (const worker of workers) router.add(worker);
  try {
    for (const worker of workers) {
      const { timeoutMs } = METHOD.initialize.limits;
      const joined = router.join(worker, me.workers.initialize, timeoutMs);
      await until(mine.signal, Promise.race([failed, joined]));
      mine.signal.throwIfAborted();
      // Not initialized yet, a worker takes no document: the page opens its own after its `initialize`.
      if (me.workers.initialize === undefined) continue;
      replay(me, worker);
    }
  } catch (error) {
    // The router of a generation that ended is closed.
    if (!mine.signal.aborted) for (const worker of workers) router.drop(worker);
    throw error;
  }
}

export function closeLauncher(me: EngineParts): void {
  me.workers.watch?.end();
  me.workers.watch = undefined;
  me.workers.launcher?.close();
  me.workers.launcher = undefined;
  me.workers.launcherPolicy = undefined;
  me.workers.launcherIsolated = false;
}

function connectWorkers(me: EngineParts, mine: Generation): void {
  const router = new Router(
    me.engine.manifest.workers.flatMap((_, i) => (mine.launched[i] ? [routed(me, mine, i)] : [])),
  );
  router.onMalformed = (worker, reason) => me.engine.onMalformed(reason, worker);
  router.onMessage = (...said) => receive(me, ...said);
  // A client on `channel` and the watchdog hear of it once the worker answered it, or is stopped.
  router.onLost = (id, error) => me.peer.lose(id, error);
  mine.router = router;
}

/** A message from the workers: the peer's, or for the clients on `channel`. */
function receive(me: EngineParts, message: Message, from?: Speaker, length?: number): void {
  // One that comes before its worker answered `initialize` is refused.
  if (from?.initialized && isRequest(message) && message.method === METHOD.applyEdit.name)
    me.workers.generation.edits = true;
  const clients = me.workers.listeners.size > 0;
  // A request the peer has no handler for is left to a client that may have one.
  const left = clients && isRequest(message) && !me.peer.serves(message.method);
  if (isResponse(message) && message.id !== null) me.runs.answered(message.id);
  if (!left && me.peer.receive(message, from, length) && !isNotification(message)) return;
  if (isResponse(message) && message.id !== null) {
    if (message.id === me.workers.initializeId && "result" in message) {
      me.workers.initializeId = undefined;
      readFeatures(me, message.result);
    }
    me.runs.pending.delete(message.id);
  }
  if (clients) me.workers.listeners.emit(textOf(message));
}

/**
 * Restarts the workers, whatever the state: `Engine.restart` says when one may begin. A state
 * listener that closes the engine, or starts it anew, at `restarting` ends this restart there.
 * The frame is kept, with what it compiled (D161), unless it does not answer (D231) or the last start in
 * it never got ready.
 * `again`: one run's end caused it (`Restarted`). `said`: what a remote or a worker said as it ended,
 * if that caused it; a run that it ends is told that.
 * Never rejects: a failure is the state `failed`.
 */
export async function restartEngine(
  me: EngineParts,
  reason: string,
  again = false,
  said?: PlaygroundError,
): Promise<void> {
  const before = me.workers.generation;
  noteUptime(me);
  const ran = me.state.kind === "ready";
  setState(me, { kind: "restarting", reason });
  if (me.workers.generation !== before) return;
  const done = restartWorkers(me, new Restarted(reason, again, said), !ran);
  me.workers.restarting = done;
  await done;
  if (me.workers.restarting === done) me.workers.restarting = undefined;
}

/**
 * The workers stop: the count of their faults starts again if they stayed up `STAYED_UP_MS` (D147), or
 * are the first whose checker got through a text or a run: the texts before it were at fault, not the workers (D233).
 */
function noteUptime(me: EngineParts): void {
  const { workers } = me;
  const { readySince, generation } = workers;
  workers.readySince = undefined;
  const stayed = readySince !== undefined && performance.now() - readySince >= STAYED_UP_MS;
  const first = !workers.proved && generation.router?.line.through === true;
  if (first) workers.proved = true;
  if (stayed || first) workers.failures = 0;
}

/**
 * The frame is gone with its workers (D231), and the next start opens another. A start that waits in it
 * fails (`FrameWatch.lost`). Workers that ran are restarted: what they computed ends with `engine-restarted`,
 * and is a fault, for it may be what ended the frame.
 */
function frameLost(me: EngineParts, fault: PlaygroundError): void {
  closeLauncher(me);
  if (me.state.kind === "ready") workersFaulted(me, fault, "frame");
  logOnce(fault);
}

/**
 * Asks the frame that a run is about to go to whether it lives (D231): it may have gone while nothing was
 * under way in it. One that does not answer is replaced, by a restart that is no fault. The run is not sent
 * yet: it goes to the new workers, unless it needs what the old ones remembered (D180). A frame in which
 * something else is under way is asked for that already.
 */
export async function checkFrame(me: EngineParts, watch: FrameWatch): Promise<void> {
  if (watch.busy || (await watch.answers())) return;
  // Meanwhile something began in it, or it was closed, or a restart asks it.
  if (watch.busy || me.workers.watch !== watch || me.state.kind !== "ready") return;
  closeLauncher(me);
  const fault = frameGone(watch.removed);
  // Nothing ended with a frame that the page took out while nothing was under way.
  if (!watch.removed) logOnce(fault);
  await restartEngine(me, fault.message, true);
}

/**
 * What a remote says of a worker that ended by what it computed, and not by the remote's own state.
 * `time` is a worker that computed too long at one go, or a session that lasted too long: the second says nothing of
 * the text, but a wrong guess costs only its marks until the next key. `cpu` is not among them: it adds up over
 * the session, so the text that uses up the rest is any.
 */
const ITS_END: ReadonlySet<unknown> = /* @__PURE__ */ new Set<CloseWord>([
  "exited",
  "memory",
  "processes",
  "time",
]);

/**
 * The worker `i` of `mine` that ran failed with `fault`, also during a restart's replay. Other than at a
 * document's text that is a fault of the workers (D147). At one, the restart holds that back, and the runs that
 * waited are sent again (D233). It is no fault then, for only the reader or the site gives the next one, with two
 * exceptions, so that no package is restarted for ever:
 * - one of these workers asked for an edit: it may give itself the next text;
 * - no checker of this engine ever got through a text or a run of its own: it is the worker that is broken.
 */
function workerFailed(me: EngineParts, mine: Generation, i: number, fault: PlaygroundError): void {
  // A worker of a generation that ended is no news: a restart or `close()` stopped it.
  if (me.workers.generation !== mine) return;
  if (me.workers.atRemote?.fellAsleep(me, mine, i, fault)) return;
  // The frame ended it for what it sent while a stopped run went on: that run's doing, not of those that wait (D180).
  if (fault.code === "output-too-long" && me.peer.stopping) {
    void restartEngine(me, "a run did not end when it was stopped", true);
    return;
  }
  me.workers.atRemote?.askAgain(me, fault, (taken) => void reconnect(me, taken));
  const { code } = fault;
  const crash =
    code === "worker-failed" || code === "output-too-long" || ITS_END.has(member(fault, "word"));
  const worker = me.engine.manifest.workers[i] as Manifest["workers"][number];
  if (!crash || !checks(worker) || !blameCrash(me, fault) || mine.edits) {
    workersFaulted(me, fault, "worker");
    return;
  }
  noteUptime(me);
  if (me.workers.proved) void restartEngine(me, fault.message, true);
  else workersFaulted(me, fault, "text");
}

/**
 * The workers that run failed with `fault` (D147). They restart at once, unless this is the
 * `FAILURES_BEFORE_PAUSE`th fault since they last ran `STAYED_UP_MS` after getting ready: then they
 * stop, the engine is `failed` with the fault, and the next run or activation starts them again
 * with the count at zero. That the restarts ended is told to the console.
 *
 * `by` says whose fault it is, and so what each run that it ends is told (D226):
 * - `worker`: a worker said it as it crashed, or its remote as it closed. The runs end with the fault,
 *   in its own code and words: a worker's are shown to a reader as a program's.
 * - `limit`: a request of the language server was left unanswered past its watchdog. The limit was that
 *   request's, so the runs end with `engine-restarted`.
 * - `frame`: the frame they ran in is gone (D231). The runs end with `engine-restarted`.
 * - `run`: one run did not end at its limit, or printed on. That run has its own error; one that waited
 *   behind it is sent again, and is the next run where the restarts are paused.
 * - `text`: the worker crashed at a document's text, which is held back now (D233). A run that waited is sent
 *   again as there: each time one text less is told, so it comes to its turn.
 */
export function workersFaulted(
  me: EngineParts,
  fault: PlaygroundError,
  by: "worker" | "limit" | "frame" | "run" | "text",
): void {
  noteUptime(me);
  const again = by === "run" || by === "text";
  const said = by === "worker" ? fault : undefined;
  const failures = ++me.workers.failures;
  if (failures < FAILURES_BEFORE_PAUSE) {
    void restartEngine(me, fault.message, again, said);
    return;
  }
  me.workers.atRemote?.noneAgain(me);
  me.workers.failures = 0;
  // The console has a crash already: that the restarts end is news of its own.
  logOnce(
    by === "worker" || by === "text" ? new Error(fault.message) : fault,
    `${fault.message}; it failed ${failures} times without running ${STAYED_UP_MS / 1000} s between and is not restarted until the next run`,
  );
  stopWorkers(me, again ? new Restarted(fault.message, true) : fault, said);
  me.failure = fault;
  setState(me, { kind: "failed", reason: fault.message });
}

/**
 * Ends the generation that runs with `reason`, and each request that waits on its workers, the
 * clients' on `channel` too: a run with `said`, if a remote or a worker said that as it ended. The
 * next generation is returned, with no worker yet.
 */
function stopWorkers(me: EngineParts, reason: Error, said?: PlaygroundError): Generation {
  const mine = nextGeneration(me, reason);
  me.peer.stop(reason instanceof Stopped ? reason : new Stopped(reason.message, said));
  for (const id of me.runs.pending)
    me.workers.listeners.emit(
      JSON.stringify(failure(id, ErrorCodes.ContentModified, reason.message)),
    );
  me.runs.pending.clear();
  me.runs.over();
  return mine;
}

/**
 * Starts the workers that ran again, then replays `initialize` (under the limit the page gave its
 * own) and the open documents. Until the replay is done nothing else reaches the new workers
 * (`Generation.replaying`): a query waits for it, and a document's change is in the replay.
 * `reopen`: in a new frame. Never rejects: a failure is the state `failed`.
 */
async function restartWorkers(me: EngineParts, reason: Restarted, reopen: boolean): Promise<void> {
  // The workers that ran start again; roles that never started stay so.
  const running = [...me.workers.ran].sort((a, b) => a - b);
  me.workers.asleep.clear();
  const mine = stopWorkers(me, reason);
  if (reopen) closeLauncher(me);
  mine.replaying = true;
  const { watch } = me.workers;
  try {
    if (watch && !(await until(mine.signal, watch.answers()))) closeLauncher(me);
    // Each where its start placed it, or here: a restart moves none to the remote. One that the
    // remote refuses now is asked for again by the next restart, by an activation of its role, and
    // once by the page itself where the refusal is one that passes (D226).
    const refusal = await startEach(me, mine, running, "restart");
    me.workers.atRemote?.askAgain(me, refusal, (taken) => void reconnect(me, taken));
    mine.signal.throwIfAborted();
    if (me.workers.initialize !== undefined) {
      const timeoutMs = me.workers.initializeTimeoutMs;
      const { result } = me.peer.call(METHOD.initialize, me.workers.initialize as never, {
        timeoutMs,
      });
      const answer = await starting(me.workers.watch, result);
      mine.signal.throwIfAborted();
      readFeatures(me, answer);
      me.peer.tell(METHOD.initialized, {});
      replay(me);
      // What a remote does not take ends its worker as it is sent: this generation is over then.
      mine.signal.throwIfAborted();
    }
    mine.replaying = false;
    me.workers.readySince = performance.now();
    setState(me, {
      kind: "ready",
      variant: me.files.variant,
      ...fallbackFields(me),
    });
  } catch (error) {
    // Its generation ended meanwhile (a close, a stop, another restart): nothing of it is left.
    if (mine.signal.aborted) return;
    mine.replaying = false;
    // A limit that was over is the page's `timeout`, as for a request of its own.
    const failed = asTimeout(error, undefined);
    me.failure = failed;
    me.workers.atRemote?.askAgain(me, failed, (taken) => void reconnect(me, taken));
    const why = failed instanceof Error ? failed : new Error(String(failed));
    mine.end(why);
    setState(me, { kind: "failed", reason: why.message });
  }
}

/**
 * The page's own attempt at the workers that the remote took away (D226): all of them, after a
 * restart that failed, or those that are missing beside what runs. A restart under way asks the
 * remote itself, and this waits for what it left; if the attempt is `taken` away meanwhile (the
 * restarts are paused, somebody asks, the engine closed, or that restart was refused with a time of its own),
 * nothing is asked. A refusal is the state's to tell.
 */
export async function reconnect(me: EngineParts, taken: AbortSignal): Promise<void> {
  const { workers } = me;
  while (workers.restarting) await workers.restarting;
  if (taken.aborted) return;
  const gone = missing(me);
  const failed = me.state.kind === "failed";
  if (!failed && (me.state.kind !== "ready" || gone.length === 0)) return;
  workers.again.spent = true;
  if (failed) return me.engine.restart("the remote is asked again");
  await bringRoles(me, gone).catch(() => {
    // It said no again, or is not there: this no longer says that the page will try.
    const { state } = me;
    if (state.kind === "ready") setState(me, { ...state });
  });
}

/** Ends the workers that run, with each start under way, and makes room for the next ones. */
function nextGeneration(me: EngineParts, reason: Error): Generation {
  me.workers.generation.end(reason);
  me.workers.generation = new Generation();
  return me.workers.generation;
}

export async function initializeWorkers(
  me: EngineParts,
  params: Infer<typeof METHOD.initialize.params>,
  timeoutMs?: number,
): Promise<Infer<typeof METHOD.initialize.result>> {
  me.workers.initialize = params;
  me.workers.initializeTimeoutMs = timeoutMs;
  if (!me.workers.generation.router) throw new RpcError(NOT_RUNNING, "not activated");
  const { result } = me.peer.call(METHOD.initialize, params, { timeoutMs });
  const answer = await starting(me.workers.watch, result);
  readFeatures(me, answer);
  me.peer.tell(METHOD.initialized, {});
  return answer;
}

/** Whether the workers a message of `row` goes to run. */
export function serves(me: EngineParts, row: Method): boolean {
  const { router, replaying } = me.workers.generation;
  return router !== undefined && !replaying && (row.role === "every" || runsRole(me, row.role));
}

export function closeEngine(me: EngineParts): void {
  me.runs.over();
  me.workers.atRemote?.noneAgain(me);
  me.workers.again.spent = false;
  // Whoever closes the engine ends its runs on purpose.
  const reason = new PlaygroundError("cancelled", "the connection closed");
  nextGeneration(me, reason);
  me.workers.ran.clear();
  me.workers.asleep.clear();
  me.workers.waking = undefined;
  me.workers.used.clear();
  me.placement.refusals.clear();
  closeLauncher(me);
  stopUnpacking(me, reason);
  me.workers.remoteLauncher?.close();
  me.workers.remoteLauncher = undefined;
  me.peer.stop(reason);
  me.workers.activations.clear();
  me.workers.restarting = undefined;
  me.workers.started = false;
  me.workers.failures = 0;
  me.workers.proved = false;
  me.workers.readySince = undefined;
  // A later activation is a fresh start: its language client initialises and opens its documents.
  me.workers.initialize = undefined;
  me.workers.workerFeatures = [];
  me.documents.open.clear();
  me.runs.pending.clear();
  // What came ahead of the start and no role asked for (D175): its room on the page is others'.
  me.files.ahead?.drop();
  setState(me, { kind: "idle" });
}
