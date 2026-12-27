/**
 * An engine's requests (docs/plan.md D50, D57, D133): each waits until the workers of its role run,
 * and has a limit.
 *
 * - **Language-server watchdog** (D50). An editor request the workers leave
 *   unanswered for `languageTimeoutMs` (60 s) restarts them: a check that
 *   never ends (a macro, a splice, a slow document) would otherwise hold the
 *   editor until the page reloads. While the worker waits for a file of its own, the time stands
 *   still (D189). The limit was that request's: a run it ends was not too slow, and ends with
 *   `engine-restarted`; the console says which request it was (D226).
 * - **Outputs.** `produce` and `action` stream items, time out (cancel, wait
 *   250 ms, restart), and fail with `Timeout` when they do. One that prints past its bound (D133)
 *   is cancelled and fails with `output-too-long`; its worker has `STOP_MS` to end it, and if it
 *   prints on, the workers restart at once (D186). After a run that said something past its end they
 *   restart in a new frame: what a loop sent meanwhile waits in the old one, before any message that
 *   would stop it. A worker that announces its steps (`playground/progress`, D57) is timed per step.
 *   A cancelled one has the rest of its limit to end, and of its bound to print, or the workers
 *   restart too. One that draws on a canvas has no end: its limit starts again with each picture it
 *   says it drew, and stands still while it stands still itself, until the page wants pictures
 *   again (D203). The session batches document changes: `session.flush()` before `produce`, so the
 *   worker has the text the reader sees.
 * - **A run that was stopped** (D180). One ended on purpose has `STOP_MS` to end, then the workers
 *   restart, and no fault is counted. It has less (`Sending.hastens`) while a run waits behind it that
 *   somebody asked for (`anew`), in the sandbox, and that is sent again after the restart. A run the
 *   worker had not taken up when another run's end restarted it is sent again, as it was admitted; any
 *   other that waited ends with `engine-restarted`.
 * - **A run whose frame is gone** (D231, `alive.ts`) ends with `engine-restarted`. The frame is asked before the
 *   run goes to it, so one that went while nothing was under way costs no run but one that needs the
 *   workers' memory.
 * - **A text the language did not come out of** (D208, D233, `stuck.ts`). A request that is over, or the
 *   worker's crash, tells which text that is, if it is one, and the restart holds it back. A run that
 *   waited behind another document's, or behind an older one of its own, is sent again, also when it was its
 *   own limit that was over; one of the held document ends with why.
 */

import { logOnce } from "../../data/log-once.ts";
import { own } from "../../protocol/freeze.ts";
import {
  checkRunInputs,
  optionValues,
  defaultTimeout,
  ErrorCodes,
  type Id,
  type Infer,
  METHOD,
  type Method,
  PlaygroundError,
  type ProduceParams,
  type ProduceResult,
  ROLES,
  type Role,
  type Trigger,
  workersFor,
} from "../../protocol/index.ts";
import type { Asking } from "../engine.ts";
import { Clock, type Sending, type Sent } from "../peer.ts";
import { usedBy } from "./asleep.ts";
import { RpcError, rowOf, Timeout } from "./rows.ts";
import { type Generation, Restarted, Stopped, until } from "./generation.ts";
import type { EngineParts } from "./parts.ts";
import { placementOf } from "./placement.ts";
import { ahead, behind, blame, CHECK_MS, give } from "./stuck.ts";
import {
  checkFrame,
  closeLauncher,
  NOT_RUNNING,
  restartEngine,
  serves,
  workersFaulted,
} from "./workers.ts";

/** The roles whose workers take a message of `row`. */
const rolesOf = ({ role }: Method): readonly Role[] => (role === "every" ? ROLES : [role]);

/** The requests that came over `channel` and wait for an answer. */
export class RunsState {
  /** The requests in flight of the clients on `channel`, answered with an error if the workers restart. */
  readonly pending = new Set<Id>();
  /** The watchdog for each of those requests (D50). */
  readonly watch = new Map<Id, Clock>();

  /** The request `id` was answered. */
  answered(id: Id): void {
    this.watch.get(id)?.stop();
    this.watch.delete(id);
  }

  /** No request waits any more: the workers stopped. */
  over(): void {
    for (const id of [...this.watch.keys()]) this.answered(id);
  }
}

/** Restarts the workers if they leave request `id` unanswered too long. */
export function watchRequest(me: EngineParts, id: Id, method: string): void {
  const ms = me.options.languageTimeoutMs ?? 60_000;
  const role = rowOf(method)?.role ?? "lsp";
  const clock = new Clock(
    ms,
    () => {
      me.runs.watch.delete(id);
      if (me.state.kind !== "ready") return;
      const reason = `the language server did not answer ${method} within ${ms / 1000} s`;
      if (blame(me, id) !== undefined) return void restartEngine(me, reason, true);
      // A fault of the workers, counted as a crash is (D147). No run reads it: the console has it.
      const fault = new PlaygroundError("timeout", reason, { ms });
      workersFaulted(me, fault, "limit");
      logOnce(fault);
    },
    () => me.peer.waits(role),
  );
  me.runs.watch.set(id, clock);
  clock.begin();
}

export async function callWorkers<P, R>(
  me: EngineParts,
  row: Method<P, R>,
  params: P,
  asking: Asking = {},
): Promise<R> {
  const options = own(asking);
  if (row.admits === "run")
    return runRequest(me, row as never, params as never, options) as Promise<never>;
  let sent: Sent<R>;
  if (row.admits === "check")
    sent = await onceRunning(me, row as Method, options, () => {
      give(me, row as Method, params, options.anew);
      return me.peer.call(row, params, options);
    });
  else {
    // A restart replays `initialize` and the documents first: a query waits for it (D147).
    const left = comesBack(me, row as Method)
      ? await held(me, row as Method, params, options)
      : undefined;
    const timed = left === undefined ? options : { ...options, timeoutMs: left };
    give(me, row as Method, params);
    if (serves(me, row as Method)) sent = me.peer.call(row, params, timed);
    else if (row.idle === "skip") return null as R;
    else {
      const why = me.state.kind === "failed" ? `: ${me.state.reason}` : "";
      throw new RpcError(NOT_RUNNING, `${row.name}: no worker of its role runs${why}`);
    }
  }
  const { id, result } = sent;
  if (row.role === "lsp") watchRequest(me, id, row.name);
  return result;
}

/**
 * Whether the document of a request changed since: its text or what goes with it. The same told
 * again, as when a language server joins (D178), is a new version and no change.
 */
function watchDocument(me: EngineParts, row: Method, params: unknown): () => boolean {
  const uri = row.document?.(params as never);
  if (uri === undefined) return () => false;
  const doc = me.documents.open.get(uri);
  const content = () => JSON.stringify([doc?.text, doc?.context]);
  const before = content();
  return () => me.documents.open.get(uri) !== doc || content() !== before;
}

/** The start that a query of `row` waits for: a restart, or its worker wakes (D240). */
const comesBack = ({ workers }: EngineParts, row: Method): Promise<void> | undefined =>
  workers.restarting ?? (row.role === "lsp" ? workers.waking : undefined);

/**
 * Holds a query asked while the workers restart, or its own wakes, until the restart is over (D147), and gives what
 * is left of its limit. The limit counts from when it was asked: a restart whose workers never get
 * ready holds it no longer. A change of its document meanwhile fails it with `ContentModified`, as
 * LSP has a server fail a request that a newer text overtook.
 */
async function held(
  me: EngineParts,
  row: Method,
  params: unknown,
  options: Sending,
): Promise<number | undefined> {
  const ms = options.timeoutMs ?? row.limits?.timeoutMs;
  const asked = performance.now();
  const changed = watchDocument(me, row, params);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late =
    ms === undefined
      ? undefined
      : new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Timeout(`${row.name} took longer than ${ms} ms`, undefined, ms)),
            ms,
          );
        });
  try {
    for (let start = comesBack(me, row); start; start = comesBack(me, row)) {
      const restart = until(options.signal, start);
      restart.catch(() => {});
      await (late ? Promise.race([restart, late]) : restart);
    }
  } finally {
    clearTimeout(timer);
  }
  if (changed())
    throw new RpcError(
      ErrorCodes.ContentModified,
      `${row.name}: its document changed while the workers restarted`,
    );
  return ms === undefined ? undefined : Math.max(1, ms - (performance.now() - asked));
}

/**
 * Sends a request of `row` once the workers of its roles are ready: after a restart in progress or
 * a first start. It goes at once then: a restart that began between would lose it. It is judged
 * first, in the same turn (`admit`).
 */
async function onceRunning<T>(
  me: EngineParts,
  row: Method,
  { signal, admit }: Asking,
  send: () => T,
): Promise<T> {
  signal?.throwIfAborted();
  // The outputs worker may start after the language server did; a start is shared.
  do await until(signal, me.engine.activate(rolesOf(row)));
  while (me.workers.restarting);
  if (me.state.kind !== "ready" || !me.workers.generation.router) {
    // They failed meanwhile, with what the engine says, or were stopped.
    if (me.state.kind === "failed" && me.failure !== undefined) throw me.failure;
    throw new PlaygroundError(
      "engine-restarted",
      `${row.name}: the workers stopped before it was sent: run it again`,
    );
  }
  admit?.();
  return send();
}

export async function runRequest<P extends { output: string }>(
  me: EngineParts,
  row: Method<P, ProduceResult>,
  params: P,
  options: Sending & Asking,
): Promise<ProduceResult> {
  const output = me.engine.manifest.outputs.find((o) => o.id === params.output);
  if (!output)
    throw new PlaygroundError(
      "protocol",
      `${me.engine.manifest.name} has no output ${JSON.stringify(params.output)}`,
      { output: params.output },
    );
  let trigger: Trigger = "demand";
  if ((row as Method) === METHOD.produce) {
    const run = params as P & ProduceParams;
    // What the host sends must fit what the output declares (D84).
    const problem = checkRunInputs(output, run);
    if (problem) throw new PlaygroundError("protocol", problem, { output: output.id });
    trigger = run.trigger;
    // The worker does not know the options or their defaults: they are the manifest's alone.
    if (output.options) params = { ...params, options: optionValues(output, run.options) };
  }
  const timeoutMs = options.timeoutMs ?? defaultTimeout(output, trigger);
  /** The step under way, if the worker names its steps (D57): the limit is then each step's. */
  let step: string | undefined;
  let sent: Sent<ProduceResult>;
  const uri = (row as Method).document?.(params as never);
  /** The version its document's text came with. */
  let since = 0;
  /** It was sent before; since it was sent last, it had more time for a text that is not its own, and that text was at fault. */
  let before = false;
  let longer = false;
  let behindText = false;
  const sending: Sending = {
    ...options,
    timeoutMs,
    longer: () => {
      const more = longer ? 0 : behind(me, sent.id, uri, since);
      longer = true;
      return more;
    },
    telling: (its, given) => {
      if (its !== METHOD.canvasEvents) return;
      const { events } = given as Infer<typeof METHOD.canvasEvents.params>;
      if (events.some((e) => e.type === "view" && !e.held)) sent.still(false);
    },
    notified: (its, given) => {
      if (its === METHOD.canvasState) {
        const { held } = given as Infer<typeof METHOD.canvasState.params>;
        sent.still(held);
        if (!held) sent.restart();
      }
      if (its !== METHOD.progress) return given;
      const progress = given as Infer<typeof METHOD.progress.params>;
      step = progress.step.slice(0, 200);
      sent.restart();
      return { ...progress, step };
    },
    stuck: (why, { stopped, loud }) => {
      if (me.state.kind !== "ready") return;
      const tooLong = why instanceof PlaygroundError && why.code === "output-too-long";
      // The frame hands on what a loop sent before the message that ends its worker: a new one (D133).
      if (loud && (tooLong || stopped)) closeLauncher(me);
      // Who stops a run sooner than it was over says nothing of the text before it.
      const text = blame(me, sent.id, stopped ? Math.max(CHECK_MS, timeoutMs) : CHECK_MS);
      behindText = text !== undefined && ahead(me, sent.id, uri, since) !== undefined;
      if (stopped) void restartEngine(me, "a run did not end when it was stopped", true);
      else if (text !== undefined) void restartEngine(me, "a check did not end", true);
      else
        workersFaulted(
          me,
          tooLong ? why : new PlaygroundError("timeout", "an output timed out", { ms: timeoutMs }),
          "run",
        );
    },
  };
  const restarted = () =>
    new PlaygroundError(
      "engine-restarted",
      "the engine was restarted before this run was over: run it again",
      { output: output.id },
    );
  // An item's action, and a run that names a session, need what the workers' memory held (D145): they go to
  // the workers that ran when they were asked, or to none.
  const remembers =
    (row as Method) !== METHOD.produce || (params as { session?: string }).session !== undefined;
  // A program that reaches outside its frame may have done so before it said anything.
  const repeats = !remembers && !me.options.network;
  /** The workers that ran when the frame was asked for this run. */
  let asked: Generation | undefined;
  /** Whether the document changed since the run was first sent. */
  let changed: (() => boolean) | undefined;
  const admit = () => {
    changed ??= watchDocument(me, row as Method, params);
    if (changed() || (remembers && asked !== me.workers.generation)) throw restarted();
    since = (uri === undefined ? undefined : me.documents.open.get(uri))?.since ?? 0;
    options.admit?.();
  };
  /** Whether the run goes to a worker in the sandbox, not on a remote. */
  const here = () => {
    const placement = placementOf(me.engine.manifest, me.placement.away);
    return workersFor(me.engine.manifest, rolesOf(row as Method)).some((i) => !placement[i]);
  };
  /** What asks the frame that the run goes to (D231); none for a run on a remote. */
  const watch = () => (here() ? me.workers.watch : undefined);
  let over: (() => void) | undefined;
  try {
    const { signal } = options;
    const frame = await onceRunning(me, row as Method, { signal }, () => {
      asked = me.workers.generation;
      return watch();
    });
    if (frame) await until(signal, checkFrame(me, frame));
    for (;;) {
      sent = await onceRunning(me, row as Method, { ...options, admit }, () => {
        // Its own text may be what the worker did not come out of since it was sent: it is over then.
        give(me, row as Method, params, options.anew && !before);
        before = true;
        longer = behindText = false;
        // A lazy file that did not come is asked for again (D189).
        me.files.missed.clear();
        over?.();
        over = watch()?.begin();
        usedBy(me, row.role);
        // A worker on a remote hears a cancel later, and often ends its program itself (D180).
        const hastens = options.anew === true && repeats && here();
        return me.peer.call(row, params, { ...sending, hastens });
      });
      try {
        const { status, items = [] } = await sent.result;
        return { status, items };
      } catch (error) {
        if (error instanceof Restarted ? error.again : behindText) {
          if (repeats && !sent.taken) continue;
          // Its own text may be the one that is held back: it ends with why.
          give(me, row as Method, params);
          throw restarted();
        }
        // The workers stopped under it: with what a remote or a worker said as it ended, or by a restart
        // that somebody asked for or another request's limit caused. A sentence of the kernel is no worker's (D226).
        if (error instanceof Stopped) throw error.said ?? restarted();
        if (!(error instanceof Timeout) || step === undefined) throw error;
        throw new Timeout(`${step} took longer than ${timeoutMs} ms`, step, timeoutMs);
      }
    }
  } finally {
    over?.();
  }
}
