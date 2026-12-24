// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Svelte's views of the model of a playground (docs/plan.md D89, D127, D154, D219). The model is any
 * playground: an element's `playground`, `createPlayground()`'s or `createModel()`'s. Its
 * snapshot is an external store: `playgroundState` reads a part of it where Svelte tracks the
 * read (`createSubscriber`, Svelte 5.7). Plain TypeScript: no rune, so `tsc` compiles it.
 */
import { createSubscriber } from "svelte/reactivity";
import type {
  PaidiaPlaygroundElement,
  PlaygroundModel,
  PlaygroundSnapshot,
} from "@paidia/core/element";
import { follow, type Selectable } from "./generated/host.ts";

export type { Selectable } from "./generated/host.ts";

/**
 * The model's snapshot, or the part `pick` returns, typed by that model's snapshot, where an
 * effect or a template reads `current`: it makes that effect run again when the part changes
 * (it is kept identical while it does not), and only then. `playground` is a getter; what it and
 * `pick` read of the component (a prop, `$state`) is followed too. While there is no model,
 * `current` is `undefined`.
 *
 *   const engine = playgroundState(() => model.current, (s) => s.state.engine);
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
  let last: { model: Selectable<S>; get: () => T | S; subscribe: () => void } | undefined;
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
 * The model of a `<Playground>` or of the bare element, where an effect or a template reads
 * `current`: `undefined` until the element has made it, on the server, and while there is no element;
 * it follows the element when a change (of `language`, say) makes a new one. `element` is a getter
 * over a `bind:element`.
 *
 *   let element = $state<PaidiaPlaygroundElement>();
 *   const model = elementPlayground(() => element);
 *   <Playground bind:element language="python" />
 */
export function elementPlayground(element: () => PaidiaPlaygroundElement | null | undefined): {
  readonly current: PlaygroundModel | undefined;
} {
  let last:
    | { element: Element; model: PlaygroundModel | undefined; subscribe: () => void }
    | undefined;
  return {
    get current() {
      const el = element();
      if (!el) return undefined;
      if (last?.element !== el) {
        const now: NonNullable<typeof last> = {
          element: el,
          model: el.playground,
          subscribe: createSubscriber((update) =>
            follow(el, (model) => {
              if (model === now.model) return;
              now.model = model;
              update();
            }),
          ),
        };
        last = now;
      }
      last.subscribe();
      return last.model;
    },
  };
}
