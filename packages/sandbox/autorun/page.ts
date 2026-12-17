// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The autorun switch on the page (docs/plan.md D109 row 4, D123): when a playground that
 * carries the mark runs by itself. A chunk loaded only when a marked playground asks for it,
 * and the only code that asks the kernel for an autorun's admission (`PageHost.autorunBy`).
 *
 * A marked playground runs only:
 *
 * - its original text: the hash of what its markup said when the element was parsed, never a
 *   script's later `value`, a stored edit, a share link, a changed page text or a
 *   collaborator's change; and only when every part of the composed document is the page's;
 * - when it is near the viewport and the document is visible, one at a time in document
 *   order, and never with Save-Data set.
 *
 * On the site's remote too: the kernel sends that text there without the reader's agreement,
 * and no other text (D109 row 4, D123).
 *
 * A refusal draws nothing: the ordinary Run stays. A playground that fails a rule that cannot
 * change (its text, its provenance, Save-Data) is dropped; one that is not near
 * or not visible waits.
 */
import type { Autorun, AutorunEntry, AutorunFacts, PageHost } from "../switch.ts";

/** The input a rule weighs besides the facts: what the browser says now. */
interface World {
  saveData: boolean;
}

const world = (): World => ({
  saveData:
    (globalThis.navigator as { connection?: { saveData?: boolean } } | undefined)?.connection
      ?.saveData === true,
});

/** Whether the facts allow an autorun for ever (not whether it is its turn). */
const allowed = (facts: AutorunFacts, now: World): boolean =>
  facts.hash === facts.originalHash &&
  facts.provenances.every((p) => p === "page") &&
  !now.saveData;

/** Document order of two elements. */
const inOrder = (a: AutorunEntry, b: AutorunEntry): number =>
  a.near === b.near
    ? 0
    : a.near.compareDocumentPosition(b.near) & Node.DOCUMENT_POSITION_FOLLOWING
      ? -1
      : 1;

export function page(_value: "marked" | "off", host: PageHost): { autorun: Autorun } {
  /** Near the viewport now, in no particular order. */
  const ready = new Set<AutorunEntry>();
  const waiting = new Map<Element, AutorunEntry>();
  let observer: IntersectionObserver | undefined;
  let running = false;

  /** Starts the first ready entry in document order, then the next when it ends. */
  const pump = (): void => {
    if (running || document.visibilityState !== "visible") return;
    const next = [...ready].sort(inOrder)[0];
    if (!next) return;
    ready.delete(next);
    if (!allowed(next.facts(), world())) {
      pump();
      return;
    }
    running = true;
    next
      .start(host.autorunBy())
      .catch(() => {})
      .finally(() => {
        running = false;
        pump();
      });
  };
  document.addEventListener("visibilitychange", pump);

  const autorun: Autorun = {
    permits: (facts) => allowed(facts, world()),
    enlist(entry) {
      if (typeof IntersectionObserver === "undefined") return () => {};
      observer ??= new IntersectionObserver(
        (changes) => {
          for (const change of changes) {
            const entered = waiting.get(change.target);
            if (!entered || !change.isIntersecting) continue;
            waiting.delete(change.target);
            observer?.unobserve(change.target);
            ready.add(entered);
          }
          pump();
        },
        { rootMargin: "100%" },
      );
      waiting.set(entry.near, entry);
      observer.observe(entry.near);
      return () => {
        waiting.delete(entry.near);
        ready.delete(entry);
        observer?.unobserve(entry.near);
      };
    },
  };
  return { autorun };
}
