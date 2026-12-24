// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `@paidia/preact/signals` (docs/plan.md D127, D154, D219): the model's `select()` slices as
 * `@preact/signals-core` signals, for a Preact site already on signals. A signal listens to the
 * model only while something watches it (the signal's `watched` and `unwatched` options), so an
 * unread one costs nothing and a component or effect that reads `.value` re-runs on the slice
 * alone. `@preact/signals-core` is an optional peer.
 *
 *   const engine = playgroundSignal(model, (s) => s.state.engine);
 */
import { computed, type ReadonlySignal, signal } from "@preact/signals-core";
import type {
  PaidiaPlaygroundElement,
  PlaygroundModel,
  PlaygroundSnapshot,
} from "@paidia/core/element";
import { follow, read, type Selectable } from "./generated/host.ts";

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
 * or a signal of one; a signal that `pick` reads is followed too. Read it in a component, an effect
 * or a `computed`: unwatched, a signal does not hear the model.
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
  /** Counts the changes of the model: the part is read again after each. */
  const changes = signal(0, {
    watched() {
      // The model may change (a signal of one): follow it while watched.
      const listen = (model: Selectable<S> | undefined) => {
        release?.();
        release = model
          ?.select((snapshot) => snapshot)
          .subscribe(() => {
            changes.value++;
          });
      };
      if (isSignal(playground)) unwatch = playground.subscribe(listen);
      else listen(playground);
    },
    unwatched() {
      unwatch?.();
      release?.();
      unwatch = release = undefined;
    },
  });
  let kept: T | S | undefined;
  return computed(() => {
    void changes.value;
    const model = isSignal(playground) ? playground.value : playground;
    kept = model ? read(model, pick, kept) : undefined;
    return kept;
  });
}

/**
 * The model of a playground element, as a signal: `undefined` until the element has made it, on
 * the server, and while there is no element; it follows the element when a change (of `language`,
 * say) makes a new one. `element` is a signal of the element (`signal(null)`, set by a callback ref).
 */
export function elementPlayground(
  element: ReadonlySignal<PaidiaPlaygroundElement | null | undefined>,
): ReadonlySignal<PlaygroundModel | undefined> {
  let stop: (() => void) | undefined;
  let unwatch: (() => void) | undefined;
  const model = signal<PlaygroundModel | undefined>(undefined, {
    watched() {
      unwatch = element.subscribe((el) => {
        stop?.();
        model.value = undefined;
        stop = undefined;
        if (el)
          stop = follow(el, (next) => {
            model.value = next;
          });
      });
    },
    unwatched() {
      unwatch?.();
      stop?.();
      unwatch = stop = undefined;
    },
  });
  return model;
}
