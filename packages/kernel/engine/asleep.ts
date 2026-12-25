/**
 * Workers of a remote that sleep (docs/plan.md D240). A remote ends a session that nobody used for a while
 * (`idle`), and one that lasted too long (`time`). Started again at once, such a worker would keep a place on the
 * remote for as long as the page is open, with nobody at it. So it is no fault, and the worker stays away:
 *
 * - **When.** At `idle`, and at `time` unless a run or an edit of the reader's went to it since it started. A text
 *   that `time` ended the check of is held back, as after a crash (D233).
 * - **Until** somebody runs what needs it, or, for the worker that checks the texts, comes back to the editor (its
 *   focus, a key or a press in it) or changes a text (`wake`). A question of the editor's wakes none: the editor may
 *   ask by itself.
 * - **Meanwhile** the engine stays as it is, `ready`, with the workers that run. What waited for the worker
 *   ends as at a restart, a run with the remote's error. As it wakes it joins the others (`Router.join`): it gets `initialize` and the texts
 *   again, under the agreement that they have.
 */

import { logOnce } from "../../data/log-once.ts";
import { member } from "../../protocol/freeze.ts";
import {
  ErrorCodes,
  failure,
  type Manifest,
  type Method,
  type PlaygroundError,
  type Role,
  ROLES,
  workersFor,
} from "../../protocol/index.ts";
import type { CloseWord } from "../../protocol/remote.ts";
import { checks, type RoutedWorker } from "../router.ts";
import { askAgain } from "./again.ts";
import { type Generation, Stopped } from "./generation.ts";
import { type EngineParts, setState } from "./parts.ts";
import { placementOf } from "./placement.ts";
import { blameCrash } from "./stuck.ts";
import { bringRoles, isRemoteError, reconnect } from "./workers.ts";

const IDLE: CloseWord = "idle";
const TIME: CloseWord = "time";

const workerAt = (me: EngineParts, i: number): Manifest["workers"][number] =>
  me.engine.manifest.workers[i] as Manifest["workers"][number];

/** Tells who shows it that a worker sleeps, wakes or runs again: the engine's state does not change. */
export function restChanged(me: EngineParts): void {
  for (const heard of [...me.files.listeners]) heard();
}

/** The reader ran or changed something: the workers for `role` are in use. */
export function usedBy(me: EngineParts, role: Method["role"]): void {
  const { manifest } = me.engine;
  for (const i of workersFor(manifest, role === "every" ? ROLES : [role])) me.workers.used.add(i);
}

/** The worker `i` of `mine` ended with `fault`: whether it sleeps now, and that is all there is to do. */
export function fellAsleep(
  me: EngineParts,
  mine: Generation,
  i: number,
  fault: PlaygroundError,
): boolean {
  const { workers, runs, peer } = me;
  const word = member(fault, "word");
  const { router } = mine;
  if (
    !router ||
    me.state.kind !== "ready" ||
    (word !== IDLE && (word !== TIME || workers.used.has(i)))
  )
    return false;
  if (word === TIME && checks(workerAt(me, i))) blameCrash(me, fault);
  if (router.line.through) workers.proved = true;
  const left = router.those().filter(({ id }) => id === workerAt(me, i).id);
  const ids = left.flatMap((worker: RoutedWorker) => router.drop(worker));
  mine.drop(i);
  mine.running.delete(i);
  workers.asleep.add(i);
  const reason = new Stopped(fault.message, fault);
  peer.stop(reason, ids);
  for (const id of ids) {
    runs.answered(id);
    if (runs.pending.delete(id))
      workers.listeners.emit(
        JSON.stringify(failure(id, ErrorCodes.ContentModified, reason.message)),
      );
  }
  restChanged(me);
  return true;
}

/** The reader is back: the worker that checks the texts starts again, if it sleeps and the texts may go to the remote. */
export function wake(me: EngineParts): void {
  const { workers } = me;
  if (me.state.kind !== "ready" || workers.restarting || workers.waking) return;
  const asleep = [...workers.asleep].filter((i) => checks(workerAt(me, i)));
  if (asleep.length === 0 || !me.options.remote?.allowed()) return;
  const waking = bringRoles(me, asleep)
    .catch((error: unknown) => {
      // A close of the engine ended it, or a restart that failed: the state says that.
      if (me.state.kind !== "ready") return;
      askAgain(me, error, (taken) => void reconnect(me, taken));
      if (!isRemoteError(error)) logOnce(error instanceof Error ? error : new Error(String(error)));
      setState(me, { ...me.state });
    })
    .finally(() => {
      if (workers.waking === waking) workers.waking = undefined;
    });
  workers.waking = waking;
}

/**
 * Whether the remote's workers for `role` (all there are, without one) sleep, or are on their way back;
 * undefined while one runs, and where none slept.
 */
export function resting(me: EngineParts, role?: Role): "asleep" | "waking" | undefined {
  const { asleep, ran, generation } = me.workers;
  if (asleep.size === 0) return undefined;
  const { manifest } = me.engine;
  const placement = placementOf(manifest, me.placement.away);
  const all = role ? workersFor(manifest, [role]) : manifest.workers.map((_, i) => i);
  const its = all.filter((i) => placement[i] && ran.has(i));
  if (its.some((i) => generation.running.has(i)) || !its.some((i) => asleep.has(i)))
    return undefined;
  return its.some((i) => generation.launched[i]) ? "waking" : "asleep";
}
