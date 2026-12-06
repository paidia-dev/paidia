// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Svelte's views of the model of a playground (docs/plan.md D89, D127). The model's
 * snapshot is an external store: `playgroundState` reads a slice of it where Svelte
 * tracks the read (`createSubscriber`, Svelte 5.7). Plain TypeScript: no rune, so `tsc`
 * compiles it.
 */
import { createSubscriber } from "svelte/reactivity";
import type {
  PaidiaPlaygroundElement,
  PlaygroundModel,
  PlaygroundSnapshot,
} from "../../element/generated/elements.ts";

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
 * The model's snapshot, or the part `pick` returns, where an effect or a template reads
 * `current`: it makes that effect run again when the part changes (the model's `select()`
 * slice, kept identical while it does not), and only then. `playground` is a getter (it may read
 * `$state`, which is tracked); while it gives no model, `current` is `undefined`.
 *
 *   const phase = playgroundState(() => lesson?.element?.playground, (s) => s.phase);
 *   {#if phase.current === "ready"}…{/if}
 */
export function playgroundState(playground: () => PlaygroundModel | null | undefined): {
  readonly current: PlaygroundSnapshot | undefined;
};
export function playgroundState<T>(
  playground: () => PlaygroundModel | null | undefined,
  pick: (snapshot: PlaygroundSnapshot) => T,
): { readonly current: T | undefined };
export function playgroundState<T>(
  playground: () => PlaygroundModel | null | undefined,
  pick?: (snapshot: PlaygroundSnapshot) => T,
): { readonly current: T | PlaygroundSnapshot | undefined } {
  let last:
    | {
        model: PlaygroundModel;
        get: () => T | PlaygroundSnapshot;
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
