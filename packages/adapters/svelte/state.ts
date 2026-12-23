// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Svelte's views of the model of a playground (docs/plan.md D89, D127, D154). The model is any
 * playground: an element's `playground`, `createPlayground()`'s or `createModel()`'s. Its
 * snapshot is an external store: `playgroundState` reads a slice of it where Svelte tracks the
 * read (`createSubscriber`, Svelte 5.7). Plain TypeScript: no rune, so `tsc` compiles it.
 */
import { createSubscriber } from "svelte/reactivity";
import type {
  PaidiaPlaygroundElement,
  PlaygroundModel,
  PlaygroundSnapshot,
} from "@paidia/core/element";

const elementSubscribers = new WeakMap<object, () => void>();

/** One subscription per object, shared by every read of it. */
function subscriberOf(
  cache: WeakMap<object, () => void>,
  key: object,
  start: Parameters<typeof createSubscriber>[0],
): () => void {
  let subscribe = cache.get(key);
  if (!subscribe) {
    subscribe = createSubscriber(start);
    cache.set(key, subscribe);
  }
  return subscribe;
}

/**
 * What `playgroundState` reads of a model: `select()`, typed by the model's snapshot `S`. Every
 * model has it: an element's and `createPlayground()`'s give a `PlaygroundSnapshot`,
 * `createModel()`'s the core's keys, and each feature's as optional (D117).
 */
export interface Selectable<S> {
  select<T>(pick: (snapshot: S) => T): { get(): T; subscribe(listener: () => void): () => void };
}

/**
 * The model's snapshot, or the part `pick` returns, typed by that model's snapshot, where an
 * effect or a template reads `current`: it makes that effect run again when the part changes
 * (the model's `select()` slice, kept identical while it does not), and only then. `playground`
 * is a getter (it may read `$state`, which is tracked); while it gives no model, `current` is
 * `undefined`.
 *
 *   const engine = playgroundState(() => lesson?.element?.playground, (s) => s.state.engine);
 *   {#if engine.current === "ready"}…{/if}
 */
export function playgroundState<S = PlaygroundSnapshot>(
  playground: () => Selectable<S> | null | undefined,
): {
  readonly current: S | undefined;
};
export function playgroundState<T, S = PlaygroundSnapshot>(
  playground: () => Selectable<S> | null | undefined,
  pick: (snapshot: S) => T,
): { readonly current: T | undefined };
export function playgroundState<T, S>(
  playground: () => Selectable<S> | null | undefined,
  pick?: (snapshot: S) => T,
): { readonly current: T | S | undefined } {
  let last:
    | {
        model: Selectable<S>;
        get: () => T | S;
        subscribe: () => void;
      }
    | undefined;
  return {
    get current() {
      const model = playground();
      if (!model) return undefined;
      if (last?.model !== model) {
        const selection = model.select((s) => (pick ? pick(s) : s));
        last = {
          model,
          get: selection.get,
          subscribe: createSubscriber((update) => selection.subscribe(update)),
        };
      }
      last.subscribe();
      return last.get();
    },
  };
}

/**
 * The model of a playground element once the element has made it, where an
 * effect or a template reads `current`: `undefined` before, and on the server.
 * `element` is a getter, often `() => lesson?.element`, over a `bind:element`.
 */
export function elementPlayground(element: () => PaidiaPlaygroundElement | null | undefined): {
  readonly current: PlaygroundModel | undefined;
} {
  return {
    get current() {
      const el = element();
      if (!el) return undefined;
      // The element may not be defined yet: its `ready` is there once it is.
      subscriberOf(elementSubscribers, el, (update) => {
        void customElements
          .whenDefined(el.localName)
          .then(() => el.ready)
          .then(update);
      })();
      return el.playground as PlaygroundModel | undefined;
    },
  };
}
