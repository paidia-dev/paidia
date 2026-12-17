// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `@paidia/preact/signals` (docs/plan.md D127, D154): the model's `select()` slices as
 * `@preact/signals-core` signals, for a Preact site already on signals. A signal listens to the
 * model only while something watches it (the signal's `watched` and `unwatched` options), so an
 * unread one costs nothing and a component or effect that reads `.value` re-runs on the slice
 * alone. `@preact/signals-core` is an optional peer.
 *
 *   const phase = playgroundSignal(model, (s) => s.phase);   // ReadonlySignal<Phase | undefined>
 */
import { type ReadonlySignal, signal } from "@preact/signals-core";
import type {
  PaidiaPlaygroundElement,
  PlaygroundModel,
  PlaygroundSnapshot,
} from "@paidia/core/element";
import type { Selectable } from "./hooks.ts";

/** A model, or a signal of one (`elementPlayground` gives one). Any model: `M` is its type. */
export type ModelSource<M extends Selectable<unknown> = PlaygroundModel> =
  | M
  | ReadonlySignal<M | undefined>;

const isSignal = <M extends Selectable<unknown>>(
  value: ModelSource<M>,
): value is ReadonlySignal<M | undefined> => "peek" in value && "subscribe" in value;

/**
 * The model's snapshot, or the part `pick` returns (kept identical while that part does not
 * change), as a signal typed by that model's snapshot; `undefined` while there is no model.
 * `playground` is any model (a `<Playground>`'s, `createPlayground()`'s or `createModel()`'s)
 * or a signal of one.
 */
export function playgroundSignal<S = PlaygroundSnapshot>(
  playground: ModelSource<Selectable<S>>,
): ReadonlySignal<S | undefined>;
export function playgroundSignal<T, S = PlaygroundSnapshot>(
  playground: ModelSource<Selectable<S>>,
  pick: (snapshot: S) => T,
): ReadonlySignal<T | undefined>;
export function playgroundSignal<T, S>(
  playground: ModelSource<Selectable<S>>,
  pick?: (snapshot: S) => T,
): ReadonlySignal<T | S | undefined> {
  let release: (() => void) | undefined;
  let unwatch: (() => void) | undefined;
  const state = signal<T | S | undefined>(undefined, {
    watched() {
      // The model may change (a signal of one): follow it while watched.
      const follow = (model: Selectable<S> | undefined) => {
        release?.();
        release = undefined;
        if (!model) {
          state.value = undefined;
          return;
        }
        const selection = model.select((s) => (pick ? pick(s) : s));
        state.value = selection.get();
        release = selection.subscribe(() => {
          state.value = selection.get();
        });
      };
      if (isSignal(playground)) {
        unwatch = playground.subscribe(follow);
      } else follow(playground);
    },
    unwatched() {
      unwatch?.();
      release?.();
      unwatch = release = undefined;
    },
  });
  return state;
}

/**
 * The model of a playground element once the element has made it, as a signal: `undefined`
 * before, and on the server. `element` is a signal of the element (a ref's `.current` set into
 * one, or `signal(null)` given to a callback ref).
 */
export function elementPlayground(
  element: ReadonlySignal<PaidiaPlaygroundElement | null | undefined>,
): ReadonlySignal<PlaygroundModel | undefined> {
  let unwatch: (() => void) | undefined;
  const model = signal<PlaygroundModel | undefined>(undefined, {
    watched() {
      unwatch = element.subscribe((el) => {
        model.value = undefined;
        if (!el || typeof customElements === "undefined") return;
        // The element may not be defined yet: its `ready` is there once it is.
        void customElements
          .whenDefined(el.localName)
          .then(() => el.ready)
          .then(() => {
            if (unwatch && element.peek() === el)
              model.value = el.playground as PlaygroundModel | undefined;
          });
      });
    },
    unwatched() {
      unwatch?.();
      unwatch = undefined;
    },
  });
  return model;
}
