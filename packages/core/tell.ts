/**
 * Code the page brought (a listener, a feature, a control) that throws where nobody waits for it
 * (docs/plan.md D229): the error is reported as one of a DOM listener's is, and what was under way goes on.
 */

/** Reports `error` as an uncaught one: the window's `error` event, and the console. Under Node, the console. */
export function report(error: unknown): void {
  if (typeof globalThis.reportError === "function") globalThis.reportError(error);
  else console.error(error);
}

/** Calls each of `listeners` there are now. One that throws is reported, and the others still hear. */
export function tell<A extends readonly unknown[]>(
  listeners: Iterable<(...heard: A) => void>,
  ...heard: A
): void {
  for (const listener of [...listeners]) {
    try {
      listener(...heard);
    } catch (error) {
      report(error);
    }
  }
}

/** `error` with a sentence before it that says whose it is; the page's own is its `cause`. */
export function because(what: string, error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  return new Error(`${what}: ${message}`, { cause: error });
}
