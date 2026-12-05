// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Svelte's views of the model of a playground (docs/plan.md D89). The model's
 * snapshot is an external store: `playgroundState` reads it where Svelte
 * tracks the read (`createSubscriber`), `playgroundStore` is a `Readable` for
 * the `$store` syntax. Plain TypeScript: no rune, so `tsc` compiles it.
 */
import { createSubscriber } from "svelte/reactivity";
import type { Readable } from "svelte/store";
import type {
  PaidiaPlaygroundElement,
  PlaygroundModel,
  PlaygroundSnapshot,
} from "../../element/generated/elements.ts";

const modelSubscribers = new WeakMap<object, () => void>();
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
 * The model's snapshot where an effect or a template reads it: a read of
 * `state.phase` or `state.code` makes that effect run again when the snapshot
 * changes. `playground` is a getter (it may read `$state`, which is tracked);
 * while it gives no model, every field is `undefined`.
 *
 *   const pg = playgroundState(() => lesson?.element?.playground);
 *   {#if pg.state?.engine === "ready"}…{/if}
 */
export function playgroundState(
  playground: () => PlaygroundModel | null | undefined,
): Readonly<Partial<PlaygroundSnapshot>> {
  return new Proxy({} as Partial<PlaygroundSnapshot>, {
    get(_target, key) {
      const model = playground();
      if (!model || typeof key !== "string") return undefined;
      subscriberOf(modelSubscribers, model, (update) => model.subscribe(update))();
      return (model.getSnapshot() as unknown as Record<string, unknown>)[key];
    },
    has: (_target, key) => typeof key === "string" && key in (playground()?.getSnapshot() ?? {}),
    ownKeys: () => Object.keys(playground()?.getSnapshot() ?? {}),
    getOwnPropertyDescriptor: (_target, key) =>
      typeof key === "string" && key in (playground()?.getSnapshot() ?? {})
        ? { enumerable: true, configurable: true }
        : undefined,
  });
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

/**
 * The model's snapshot as a Svelte store, for the `$store` syntax: `subscribe`
 * calls `run` at once, then after each change.
 *
 *   const snapshot = playgroundStore(model);
 *   {$snapshot.phase}
 */
export function playgroundStore(playground: PlaygroundModel): Readable<PlaygroundSnapshot> {
  return {
    subscribe(run) {
      run(playground.getSnapshot());
      return playground.subscribe(() => run(playground.getSnapshot()));
    },
  };
}
