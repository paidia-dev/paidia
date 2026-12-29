/**
 * What an engine's workers may send that belongs to no run (docs/plan.md D240): the page reads each message on
 * its own thread, and what a long one costs depends on its shape, so characters are counted. The page
 * counts (`kernel/router.ts`), and the frame before it (`frame.ts`), for a page that gets no turn.
 */
import { MAX_TEXT } from "./messages.ts";

/**
 * How many characters of it come back each second, for all the workers together: more than the busiest language
 * server sent (measured in D240, with what reading them costs).
 */
export const OTHERS_PER_SECOND = 4 * 1024 * 1024;
/** How many each worker may hold at once: the longest message, and a second's beside it. */
export const OTHERS_AT_ONCE = MAX_TEXT + OTHERS_PER_SECOND;

/** What the frame and the page say of a worker that sent more. */
export const TOO_MANY = `it sent more than ${OTHERS_AT_ONCE} characters that belong to no run, and its share of the ${OTHERS_PER_SECOND} more that a package's workers have each second`;

/** What the workers that run together may still send. */
export class Others<Worker> {
  readonly #left = new Map<Worker, number>();
  /** What came back and no worker took yet: never more than they lack. */
  #spare = 0;
  #at = performance.now();

  join(worker: Worker): void {
    this.#left.set(worker, OTHERS_AT_ONCE);
  }

  leave(worker: Worker): void {
    this.#left.delete(worker);
  }

  /** Whether a message of `length` is still within what `worker` may send; it is taken off then. */
  take(worker: Worker, length: number): boolean {
    const now = performance.now();
    let lacking = 0;
    for (const left of this.#left.values()) lacking += OTHERS_AT_ONCE - left;
    // Never less than nothing: a test that takes the clock into its own hands begins it anew.
    const back = (Math.max(0, now - this.#at) / 1000) * OTHERS_PER_SECOND;
    this.#spare = Math.min(lacking, this.#spare + back);
    this.#at = now;
    const had = this.#left.get(worker) ?? 0;
    const more = Math.min(this.#spare, OTHERS_AT_ONCE - had);
    this.#spare -= more;
    const fits = length <= had + more;
    if (this.#left.has(worker)) this.#left.set(worker, had + more - (fits ? length : 0));
    return fits;
  }
}
