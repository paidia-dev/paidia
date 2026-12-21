/**
 * Whose turn it is to be made ready ahead of the reader (docs/plan.md D175): one queue for the page.
 *
 * - **Behind the page.** A turn begins once the page has loaded, the browser is idle and the
 *   document is visible; in a hidden one the turns wait.
 * - **One at a time, in document order.** A playground far below counts like one in view. One with
 *   no element comes after those with one, in the order they came.
 * - **Again**, only where the kernel says that asking again may bring more: a place or room came
 *   free, or what was ready was given back. A file that does not come is not asked for again.
 */

import type { Prepared } from "../../kernel/index.ts";

/** A playground to make ready. */
export interface Waiting {
  /** Its element, whose place in the document gives the turn. */
  readonly element: Element | undefined;
  /** Its turn; resolves with what came of it. */
  turn(): Promise<Prepared>;
}

const waiting = new Set<Waiting>();
/** Those who had a turn and may have another. */
const later = new Set<Waiting>();
let going = false;
let listening = false;

const loaded = (): Promise<unknown> =>
  document.readyState === "complete"
    ? Promise.resolve()
    : new Promise((resolve) => addEventListener("load", resolve, { once: true }));

/** Where the browser cannot tell that it is idle, a moment later. */
const idle = (): Promise<unknown> => {
  const g = globalThis as { requestIdleCallback?: (then: () => void) => unknown };
  return new Promise<void>((resolve) => {
    if (g.requestIdleCallback) g.requestIdleCallback(() => resolve());
    else setTimeout(resolve, 200);
  });
};

const before = (a: Waiting, b: Waiting): boolean =>
  a.element !== undefined &&
  (b.element === undefined ||
    Boolean(a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING));

/** The first of those that wait, in document order. */
function next(): Waiting | undefined {
  let first: Waiting | undefined;
  for (const one of waiting) if (!first || before(one, first)) first = one;
  return first;
}

async function go(): Promise<void> {
  if (going) return;
  going = true;
  try {
    while (waiting.size > 0) {
      await loaded();
      await idle();
      // The document's `visibilitychange` goes on from here.
      if (document.visibilityState !== "visible") return;
      const one = next();
      if (!one) return;
      waiting.delete(one);
      later.add(one);
      const { again } = await one.turn();
      if (again) void again.then(() => back(one));
      else later.delete(one);
    }
  } finally {
    going = false;
  }
}

/** One that had a turn has another, unless it was taken away. */
function back(one: Waiting): void {
  if (!later.delete(one)) return;
  waiting.add(one);
  void go();
}

/** Gives `one` a turn; the function returned takes it away, and leaves a turn that began alone. */
export function enlist(one: Waiting): () => void {
  if (!listening) {
    listening = true;
    document.addEventListener("visibilitychange", () => void go());
  }
  waiting.add(one);
  void go();
  return () => {
    waiting.delete(one);
    later.delete(one);
  };
}

/** A playground left the page: an engine that waits for it alone has a place for another. */
export function left(): void {
  for (const one of [...later]) back(one);
}
