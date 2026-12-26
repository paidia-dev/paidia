/**
 * What a press of the reader's did, said once to a screen reader (docs/plan.md D172): a hint that they
 * opened, code that was replaced or came back. The one that acts tells it (`tellReader`), whichever view
 * drew its button, and the playground's live region says it (`onTold`). Unlike an acknowledgement
 * (D143) it is no word on the button, and nothing says it that only looks at the state: what comes back by itself,
 * as a hint after an undone Reset, is not said as if it were new.
 */
import type { Model } from "./facade.ts";
import type { MessageKey, Params } from "./i18n.ts";

type Listener = (key: MessageKey, params?: Params) => void;

const listeners = new WeakMap<Model, Set<Listener>>();

/** Has the live region of each view of `pg` say `key`. */
export function tellReader(pg: Model, key: MessageKey, params?: Params): void {
  for (const listener of listeners.get(pg) ?? []) listener(key, params);
}

/** Calls `listener` with each sentence that is told; returns the way to stop. */
export function onTold(pg: Model, listener: Listener): () => void {
  const its = listeners.get(pg) ?? new Set();
  listeners.set(pg, its);
  its.add(listener);
  return () => its.delete(listener);
}

/** Replaces the code with `replace`, and says so if it did: whether it can be undone as the editor has it. */
export function replaceSaid(pg: Model, replace: () => void): void {
  const before = pg.code;
  replace();
  if (pg.code !== before)
    tellReader(pg, pg.snapshot.history?.undo ? "codeReplaced" : "srCodeReplaced");
}
