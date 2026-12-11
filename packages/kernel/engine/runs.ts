/**
 * An engine's requests (docs/plan.md D50, D57, D133): each waits until the workers of its role run,
 * and has a limit.
 *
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

import { own } from "../../protocol/freeze.ts";
import {
  checkRunInputs,
  defaultTimeout,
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
} from "../../protocol/index.ts";
import type { Asking } from "../engine.ts";
import { RpcError, type Sending, Timeout } from "../peer.ts";
import type { EngineParts } from "./parts.ts";
import { NOT_RUNNING, serves } from "./workers.ts";

/** The roles whose workers take a message of `row`. */
const rolesOf = ({ role }: Method): readonly Role[] => (role === "every" ? ROLES : [role]);

/** The requests that came over `channel` and wait for an answer. */
export class RunsState {
  /** The requests in flight of the clients on `channel`, answered with an error if the workers restart. */
  readonly pending = new Set<Id>();
  /** The watchdog's timer for each of those requests (D50). */
  readonly watch = new Map<Id, ReturnType<typeof setTimeout>>();
}

/** Restarts the workers if they leave request `id` unanswered too long. */
export function watchRequest(me: EngineParts, id: Id, method: string): void {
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

export async function callWorkers<P, R>(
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

export async function runRequest<P extends { output: string }>(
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
