/**
 * The `follow` feature (docs/plan.md D95, D117): an output that declares `follow: "cursor"` and is
 * live is produced again where the cursor rests.
 *
 * - **The cursor.** Once the cursor rests `followDelayMs` ms (250 by default, 0 at once, live
 *   through `update()`), each such output is produced again at the selection. Only the CodeMirror
 *   rungs tell where the cursor is (D120): the feature's editor part (`follow.editor.ts`), loaded
 *   once such an output has run, since none is produced again before.
 * - **A place held.** `hold(offset)` produces them at that place of the reader's code at once, and
 *   the cursor moves them no more until `release()`. The `steps` feature holds them at the step
 *   position while the reader steps.
 * - Each request supersedes the last, and the feature's end cancels the one running. A run is the
 *   site's call: on a foreign document the kernel refuses it until the reader presses Run (D115). Once there was a step
 *   it shows what a check has reached (`CorePort.shows`), so a yes to a check on the site's remote covers it (D249).
 * - **From the first run on.** An output is asked again once a run of this playground's was its last, on
 *   the code as it is (`CorePort.ran`): a seeded one is not, and one whose run is under way, was given up or
 *   failed is, though it still shows the result before (D229).
 *
 * The table loads it for a package with an output that follows the cursor.
 */
import { SUPERSEDED } from "../../kernel/index.ts";
import { type CorePort, coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";

/** What `feature("follow")` gives. */
export interface FollowApi {
  /** Produces what follows the cursor at `offset` of the reader's code at once, and keeps it there. */
  hold(offset: number): void;
  /** Follows the cursor again, once it rests. */
  release(): void;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    follow: FollowApi;
  }
}

/** How long the cursor rests before what follows it is produced again, in ms, by default. */
export const FOLLOW_DELAY = 250;

/** The follower of one playground: the API, and `moved()`, which the editor's part calls. */
export interface Follower extends FollowApi {
  /** The cursor moved: what follows it is produced again once it rests, unless a place is held. */
  moved(): void;
}

/** The editor's part: a chunk of its own, with CodeMirror's view. */
const PART = { load: () => import("./follow.editor.ts").then((m) => m.followPart) };

/** Makes the follower of `host`; it stops with the feature. */
export function follower(host: FeatureHost, core: Pick<CorePort, "ran" | "shows">): Follower {
  const model = host.model;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let asking: AbortController | undefined;
  /** The place held, an offset of the reader's code; none while the cursor leads. */
  let held: number | undefined;
  /** Whether the reader has stepped: a step's place is one that a check has reached. */
  let stepped = false;

  /** Produces the live outputs that follow the cursor again: at `at`, or at the selection. */
  const produce = (at: number | undefined) => {
    clearTimeout(timer);
    asking?.abort(SUPERSEDED);
    const controller = new AbortController();
    asking = controller;
    stepped ||= model.snapshot.checked !== undefined;
    for (const o of model.outputs) {
      if (o.follow !== "cursor" || !core.ran(o.id)) continue;
      void model
        .run(o.id, {
          ...(at === undefined ? {} : { range: { from: at, to: at } }),
          signal: controller.signal,
          by: stepped ? core.shows() : "site",
        })
        .catch(() => {});
    }
  };
  host.onDispose(() => {
    clearTimeout(timer);
    asking?.abort(SUPERSEDED);
  });

  const made: Follower = {
    moved() {
      clearTimeout(timer);
      if (held !== undefined) return;
      const delay = Math.max(0, host.options().followDelayMs ?? FOLLOW_DELAY);
      timer = setTimeout(() => produce(undefined), delay);
    },
    hold(offset) {
      if (held === offset) return;
      held = offset;
      produce(offset);
    },
    release() {
      if (held === undefined) return;
      held = undefined;
      made.moved();
    },
  };
  return made;
}

export const follow = coreFeature({
  name: "follow",
  install: (host: FeatureHost, core: CorePort): FollowApi => {
    const made = follower(host, core);
    const model = host.model;
    // The cursor matters from the first run on. Picked again at each change of the model.
    const ran = model.select(() =>
      model.outputs.some((o) => o.follow === "cursor" && core.ran(o.id)),
    );
    const attach = () => {
      if (!ran.get()) return;
      off();
      host.editor.part({ codemirror: { load: () => PART.load().then((part) => part(made)) } });
    };
    const off = ran.subscribe(attach);
    host.onDispose(off);
    attach();
    return { hold: made.hold, release: made.release };
  },
});
