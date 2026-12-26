/**
 * One generation of an engine's workers (docs/plan.md D133): those that run together, from a first
 * start or a restart until the next restart or `close()`.
 *
 * A start belongs to the generation it began in. It keeps its workers there and waits its turn
 * there. Each of its waits is an `until` of the generation's signal, so the end of the generation
 * ends the start, with the reason. Nobody waits for a worker that was stopped, and a start that
 * was overtaken reaches no worker that came after it.
 */

import { ErrorCodes, type PlaygroundError } from "../../protocol/index.ts";
import type { Router } from "../router.ts";
import type { Launched } from "../sandbox.ts";
import { RpcError } from "./rows.ts";

/**
 * The workers stopped under a request that waited for them. A language client reads it as LSP's
 * `ContentModified`; a run ends with `said`, or with `engine-restarted` where nobody said anything (D226).
 */
export class Stopped extends RpcError {
  /**
   * What a remote said as it closed its worker, or a worker as it crashed, where that stopped them.
   * None where a limit did: that was one request's, and no other was too slow for it.
   */
  readonly said: PlaygroundError | undefined;

  constructor(reason: string, said?: PlaygroundError) {
    super(ErrorCodes.ContentModified, reason);
    this.said = said;
  }
}

/**
 * Why a restart ends a generation, and each request that waits for its workers. A start that hears
 * it begins again among the new workers.
 */
export class Restarted extends Stopped {
  /** One run's end caused it: the runs its worker had not taken up are sent again (D180). */
  readonly again: boolean;

  constructor(reason: string, again: boolean, said?: PlaygroundError) {
    super(reason, said);
    this.again = again;
  }
}

/** What `wait` gives, or the reason of `signal` if it is aborted first. */
export function until<T>(signal: AbortSignal | undefined, wait: Promise<T>): Promise<T> {
  if (!signal) return wait;
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    void wait.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

export class Generation {
  /** The launched workers, by their index in the manifest: those that start, and those that run. */
  readonly launched: (Launched | undefined)[] = [];
  /** Of those, the ones that the site's remote runs. */
  readonly remote = new Set<number>();
  /** Those that run: ready, and joined to the router. */
  readonly running = new Set<number>();
  /** Ends each of them as one that failed, for what it sent (D240). */
  readonly fail: ((why: PlaygroundError) => void)[] = [];
  router: Router | undefined;
  /**
   * A restart replays `initialize` and the open documents to these workers: until it is done,
   * nothing else is sent to them (D147).
   */
  replaying = false;
  /** One of these workers asked for an edit of a document: the texts may change by what they say alone (D233). */
  edits = false;
  readonly #over = new AbortController();
  /** Aborted when the generation ends, with the reason. */
  readonly signal = this.#over.signal;
  #turn: Promise<unknown> = Promise.resolve();

  /** Runs `start` after the starts before it: they share the sandbox and the router. */
  inTurn(start: () => Promise<void>): Promise<void> {
    const mine = this.#turn.then(() => {
      this.signal.throwIfAborted();
      return start();
    });
    this.#turn = mine.catch(() => {});
    return mine;
  }

  /** Stops a worker whose start failed, and forgets it. */
  drop(i: number): void {
    this.launched[i]?.stop();
    this.launched[i] = undefined;
    this.remote.delete(i);
  }

  /** Stops the workers, and each start that is under way with `reason`. */
  end(reason: Error): void {
    this.#over.abort(reason);
    for (const l of this.launched) l?.stop();
    this.launched.length = 0;
    this.running.clear();
    this.router?.close();
    this.router = undefined;
  }
}
