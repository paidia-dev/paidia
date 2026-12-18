/**
 * The `follow` feature's part of the editor (docs/plan.md D95): each move of the cursor is told to
 * the follower, which waits for it to rest. On the `basic` and `full` rungs; `plain` tells no
 * cursor (D120).
 */
import type { Extension } from "@codemirror/state";
import { ViewPlugin } from "@codemirror/view";
import type { Follower } from "./follow.ts";

/** The part for one playground's follower: the same plugin for every editor and context. */
export function followPart(follower: Pick<Follower, "moved">): () => Extension {
  const plugin = ViewPlugin.define(() => ({
    update(update) {
      if (update.selectionSet) follower.moved();
    },
  }));
  return () => plugin;
}
