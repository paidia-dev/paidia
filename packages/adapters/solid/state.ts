// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Solid's views of the model of a playground (docs/plan.md D127). The model's `select()` slices
 * are external stores: `createPlaygroundState` is an accessor over `from()` that changes when
 * the slice does, and `createElementPlayground` gives the model of an element once the element
 * has made it. Solid 2.
 */
import { type Accessor, createMemo, createSignal, from } from "solid-js";
import type {
  PaidiaPlaygroundElement,
  PlaygroundModel,
  PlaygroundSnapshot,
} from "../../element/generated/elements.ts";

/**
 * The model's snapshot, or the part `pick` returns (kept identical while that part does not
 * change), as an accessor; `undefined` while there is no model. `playground` is a model or an
 * accessor of one (`createElementPlayground` gives one).
 *
 *   const [model, ref] = createElementPlayground();
 *   const phase = createPlaygroundState(model, (s) => s.phase);
 */
export function createPlaygroundState(
  playground: PlaygroundModel | Accessor<PlaygroundModel | null | undefined>,
): Accessor<PlaygroundSnapshot | undefined>;
export function createPlaygroundState<T>(
  playground: PlaygroundModel | Accessor<PlaygroundModel | null | undefined>,
  pick: (snapshot: PlaygroundSnapshot) => T,
): Accessor<T | undefined>;
export function createPlaygroundState<T>(
  playground: PlaygroundModel | Accessor<PlaygroundModel | null | undefined>,
  pick?: (snapshot: PlaygroundSnapshot) => T,
): Accessor<T | PlaygroundSnapshot | undefined> {
  const model = typeof playground === "function" ? playground : () => playground;
  return createMemo<T | PlaygroundSnapshot | undefined>(
    () => {
      const current = model();
      if (!current) return undefined;
      const selection = current.select((s) => (pick ? pick(s) : s));
      return from<T | PlaygroundSnapshot>((next) => {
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
