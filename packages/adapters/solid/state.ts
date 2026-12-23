// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Solid's views of the model of a playground (docs/plan.md D127, D154). The model is any
 * playground: an element's `playground`, `createPlayground()`'s or `createModel()`'s. Its
 * `select()` slices are external stores: `createPlaygroundState` is an accessor over `from()` that changes when
 * the slice does, and `createElementPlayground` gives the model of an element once the element
 * has made it. Solid 2.
 */
import { type Accessor, createMemo, createSignal, from } from "solid-js";
import type {
  PaidiaPlaygroundElement,
  PlaygroundModel,
  PlaygroundSnapshot,
} from "@paidia/core/element";

/**
 * What `createPlaygroundState` reads of a model: `select()`, typed by the model's snapshot `S`.
 * Every model has it: an element's and `createPlayground()`'s give a `PlaygroundSnapshot`,
 * `createModel()`'s the core's keys, and each feature's as optional (D117).
 */
export interface Selectable<S> {
  select<T>(pick: (snapshot: S) => T): { get(): T; subscribe(listener: () => void): () => void };
}

/**
 * The model's snapshot, or the part `pick` returns (kept identical while that part does not
 * change), as an accessor typed by that model's snapshot; `undefined` while there is no model.
 * `playground` is a model or an accessor of one (`createElementPlayground` gives one).
 *
 *   const [model, ref] = createElementPlayground();
 *   const engine = createPlaygroundState(model, (s) => s.state.engine);
 */
export function createPlaygroundState<S = PlaygroundSnapshot>(
  playground: Selectable<S> | Accessor<Selectable<S> | null | undefined>,
): Accessor<S | undefined>;
export function createPlaygroundState<T, S = PlaygroundSnapshot>(
  playground: Selectable<S> | Accessor<Selectable<S> | null | undefined>,
  pick: (snapshot: S) => T,
): Accessor<T | undefined>;
export function createPlaygroundState<T, S>(
  playground: Selectable<S> | Accessor<Selectable<S> | null | undefined>,
  pick?: (snapshot: S) => T,
): Accessor<T | S | undefined> {
  const model = typeof playground === "function" ? playground : () => playground;
  return createMemo<T | S | undefined>(
    () => {
      const current = model();
      if (!current) return undefined;
      const selection = current.select((s) => (pick ? pick(s) : s));
      return from<T | S>((next) => {
        next(selection.get());
        return selection.subscribe(() => next(selection.get()));
      }) as never;
    },
    { loadingValue: undefined },
  );
}

/**
 * The model of a playground element once the element has made it: an accessor, which is
 * `undefined` before and on the server, and the `ref` to give the element.
 *
 *   const [model, ref] = createElementPlayground();
 *   <Playground ref={ref} language="python" />
 */
export function createElementPlayground(): [
  model: Accessor<PlaygroundModel | undefined>,
  ref: (element: PaidiaPlaygroundElement) => void,
] {
  const [model, setModel] = createSignal<PlaygroundModel | undefined>(undefined);
  const ref = (element: PaidiaPlaygroundElement): void => {
    if (typeof customElements === "undefined") return;
    // The element may not be defined yet: its `ready` is there once it is.
    void customElements
      .whenDefined(element.localName)
      .then(() => element.ready)
      .then(() => setModel(element.playground as PlaygroundModel | undefined));
  };
  return [model, ref];
}
