// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * How a part of a view follows the model (docs/plan.md D140): it names the slice it draws
 * (`pick`), and `apply` draws it now and again only after a change of the model changed that
 * slice. A slice is compared by content, as `select()` compares one (`share`): a new object
 * equal to the last is no change. Typing changes the code and no part's slice but the static
 * code's, so the toolbar, the tabs and the output draw nothing.
 *
 * The pick runs at every notification of the model, not only when the snapshot moved: a part
 * may also read what the snapshot does not carry and the model notifies about (the code's
 * tokens, which arrive with the highlighter).
 */
import type { PlaygroundModel, PlaygroundSnapshot } from "../core/facade.ts";
import { share } from "../core/store.ts";

/** Stops what made it. */
export type Disposer = () => void;

/** Draws `pick`'s slice of `pg` with `apply`: now, then at each change of the slice. */
export function watch<T>(
  pg: PlaygroundModel,
  pick: (snapshot: PlaygroundSnapshot) => T,
  apply: (value: T) => void,
): Disposer {
  let value = pick(pg.snapshot);
  apply(value);
  return pg.subscribe(() => {
    const next = share(value, pick(pg.snapshot), true);
    if (next === value) return;
    value = next;
    apply(next);
  });
}
