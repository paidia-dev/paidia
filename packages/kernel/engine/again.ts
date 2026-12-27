/**
 * A remote that took a worker away for now is asked for it once more, by the page (docs/plan.md D226):
 * a deploy, a full queue and a busy address pass, and without this every open page stays as it is until
 * its reader presses Run.
 *
 * - **Only what was in use.** A worker that ran on the remote and that it closed, or would not take
 *   back, with 4503, 4429 or 4512. A first start that it refuses is told to the reader, who asks again.
 * - **After the restart, once.** The restart that follows a worker's end asks the remote at once, as it
 *   always did (D125): another machine behind the address may take the worker. If that is refused, the
 *   page asks once more, after the seconds the remote named and some more, drawn by lot, so that the
 *   pages of a site do not all come at the same moment. If it refuses again, it is left alone until
 *   somebody asks for the worker, or until it took one. A page that is hidden waits until it is shown.
 * - **By what the remote said last.** A deploy is two answers: the close names one time, and the
 *   restart's refusal a moment later another, the operator's own. The later one holds, also where it
 *   says that no attempt is worth a timer.
 * - **For a worker that is missing.** One with a browser variant runs here from the refused restart on
 *   (D125), and nothing is asked for it.
 * - **The connection and the documents, no run.** The attempt is a restart's: it initializes the worker
 *   and tells it the texts it had, under the same agreement as before (`EngineRemote.allowed`).
 */

import { member } from "../../protocol/freeze.ts";
import { CloseCodes } from "../../protocol/close-codes.ts";
import { type EngineParts, setState } from "./parts.ts";

/** What a close said that passes: no room or maintenance, this reader's caps, a deploy. */
const PASSING: readonly unknown[] = [CloseCodes.full, CloseCodes.clientLimit, CloseCodes.draining];

/** How long to wait for a remote that did not say, and the longest wait that is worth a timer, in seconds. */
const WAIT_S = 10;
const MAX_WAIT_S = 3_600;

/** The next attempt, or that there is none. */
export interface AgainState {
  /** While an attempt is to come: about how many seconds after the remote last said so. */
  seconds: number | undefined;
  /** The page's attempt asked the remote: the next is somebody's. One that still waits for a restart did not. */
  spent: boolean;
  /** Takes the attempt away: one that is to come, and one that waits for a restart to end. */
  stop: (() => void) | undefined;
}

/** No attempt comes by itself any more. */
export function noneAgain(me: EngineParts): void {
  const { again } = me.workers;
  again.stop?.();
  again.stop = undefined;
  again.seconds = undefined;
}

/**
 * The remote took a worker away that ran, or would not take it back, with `error`: `attempt` comes by
 * itself, if that may help and the page has not made its own yet. What it said before counts no more.
 * `attempt` gets a signal that aborts once the attempt is taken away.
 */
export function askAgain(
  me: EngineParts,
  error: unknown,
  attempt: (taken: AbortSignal) => void,
): void {
  const { again } = me.workers;
  if (again.spent || !PASSING.includes(member(error, "closeCode"))) return;
  noneAgain(me);
  const told = member(error, "retrySeconds");
  const wait = typeof told === "number" ? told : WAIT_S;
  if (wait > MAX_WAIT_S) return;
  const seconds = Math.ceil(wait + Math.random() * Math.max(5, wait / 2));
  again.seconds = seconds;
  const page = globalThis.document as Document | undefined;
  const taken = new AbortController();
  const waits = (): void => {
    clearTimeout(timer);
    page?.removeEventListener("visibilitychange", go);
  };
  const go = (): void => {
    if (page?.visibilityState === "hidden") return;
    waits();
    again.seconds = undefined;
    const { state } = me;
    if (me.options.remote?.allowed()) attempt(taken.signal);
    // Not where the reader has not agreed, or no more: a press asks them, and the state no longer says that the page will.
    else if (state.kind === "ready" || state.kind === "failed") setState(me, { ...state });
  };
  const timer = setTimeout(() => {
    page?.addEventListener("visibilitychange", go);
    go();
  }, seconds * 1000);
  again.stop = () => {
    waits();
    taken.abort();
  };
}
