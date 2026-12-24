// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Solid's views of the model of a playground (docs/plan.md D127, D154, D219). The model is any
 * playground: an element's `playground`, `createPlayground()`'s or `createModel()`'s. Its snapshot is
 * an external store: `createPlaygroundState` is an accessor over `from()` that changes when the
 * part read does, and `createElementPlayground` gives the model of an element. Solid 2.
 */
import { type Accessor, createMemo, createSignal, from, onCleanup } from "solid-js";
import type {
  PaidiaPlaygroundElement,
  PlaygroundModel,
  PlaygroundSnapshot,
} from "@paidia/core/element";
import { follow, read, type Selectable } from "./generated/host.ts";

export type { Selectable } from "./generated/host.ts";

/**
 * The model's snapshot, or the part `pick` returns (kept identical while that part does not
 * change), as an accessor typed by that model's snapshot; `undefined` while there is no model.
 * `playground` is a model or an accessor of one (`createElementPlayground` gives one); what `pick`
 * reads of the component (a prop, a signal) is followed too.
 *
 *   const [playground, ref] = createElementPlayground();
 *   const engine = createPlaygroundState(playground, (s) => s.state.engine);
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
  /** The snapshot, which changes with the model: the part is read again after each change. */
  const snapshot = createMemo<S | undefined>(
    () => {
      const whole = model()?.select((s) => s);
      if (!whole) return undefined;
      return from<S>((next) => {
        next(whole.get());
        return whole.subscribe(() => next(whole.get()));
      }) as never;
    },
    { loadingValue: undefined },
  );
  return createMemo<T | S | undefined>((kept) => {
    snapshot();
    const current = model();
    return current ? read(current, pick, kept) : undefined;
  });
}

/**
 * The model of a `<Playground>` or of the bare element, as an accessor, and the `ref` to give it. The
 * model is `undefined` until the element has made it, on the server, and once the element has left
 * the page; it follows the element when a change (of `language`, say) makes a new one.
 *
 *   const [playground, ref] = createElementPlayground();
 *   <Playground ref={ref} language="python" />
 */
export function createElementPlayground(): [
  playground: Accessor<PlaygroundModel | undefined>,
  ref: (element: PaidiaPlaygroundElement) => void,
] {
  // Written while Solid makes the element, where that has its model already.
  const [playground, setPlayground] = createSignal<PlaygroundModel | undefined>(undefined, {
    ownedWrite: true,
  });
  let stop = (): void => {};
  onCleanup(() => stop());
  const ref = (element: PaidiaPlaygroundElement): void => {
    stop();
    // The element before this one, of a branch that closed, does not say that it left any more.
    setPlayground(undefined);
    stop = follow(element, (model) => void setPlayground(() => model));
  };
  return [playground, ref];
}
