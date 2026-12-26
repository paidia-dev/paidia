// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What did not load is asked for again (docs/plan.md D247): at the reader's next turn to it, which
 * each owner hears for itself, and once when the browser says that it is `online` again, which is
 * heard here for all of them. Nothing asks by itself in between. A second attempt loads files; it
 * starts no run. A store that did not answer is asked again by the same event (D246).
 */
const waiting = new Set<() => void>();

function online(): void {
  const all = [...waiting];
  waiting.clear();
  globalThis.removeEventListener?.("online", online);
  for (const again of all) {
    try {
      again();
    } catch (error) {
      reportError(error);
    }
  }
}

/** Calls `again` once, at the browser's next `online`. The returned function takes that back. */
export function onceOnline(again: () => void): () => void {
  if (waiting.size === 0) globalThis.addEventListener?.("online", online);
  waiting.add(again);
  return () => {
    waiting.delete(again);
    if (waiting.size === 0) globalThis.removeEventListener?.("online", online);
  };
}
