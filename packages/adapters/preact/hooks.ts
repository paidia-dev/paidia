// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Hooks over the model of a playground (docs/plan.md D87, D154, D219). The model is any playground: a
 * `<Playground>`'s `playground`, `createPlayground()`'s or `createModel()`'s. Its snapshot is an
 * external store; these re-render when the part read changes.
 */
import type { RefCallback } from "preact";
import { useCallback, useLayoutEffect, useReducer, useRef, useState } from "preact/hooks";
import type {
  PaidiaPlaygroundElement,
  PlaygroundModel,
  PlaygroundSnapshot,
} from "@paidia/core/element";
import { follow, read, type Selectable } from "./generated/host.ts";

export type { Selectable } from "./generated/host.ts";

/**
 * The model's snapshot, or the part `pick` returns (kept identical while that part does not
 * change), typed by that model's snapshot; `undefined` while there is no model. `pick` may read
 * anything the component renders with (a prop, a state): the value is what the `pick` of this
 * rendering gives.
 */
export function usePlaygroundState<S = PlaygroundSnapshot>(
  playground: Selectable<S> | null | undefined,
): S | undefined;
export function usePlaygroundState<T, S = PlaygroundSnapshot>(
  playground: Selectable<S> | null | undefined,
  pick: (snapshot: S) => T,
): T | undefined;
export function usePlaygroundState<T, S>(
  playground: Selectable<S> | null | undefined,
  pick?: (snapshot: S) => T,
): T | S | undefined {
  const [, draw] = useReducer((n: number) => n + 1, 0);
  /** What the last rendering on the page gave, and how it reads the model. */
  const shown = useRef<{ value: T | S | undefined; read: () => T | S | undefined }>(undefined);
  const now = (kept: T | S | undefined) => (playground ? read(playground, pick, kept) : undefined);
  const value = now(shown.current?.value);
  useLayoutEffect(() => {
    shown.current = { value, read: () => now(value) };
  });
  useLayoutEffect(() => {
    if (!playground) return;
    const look = () => {
      if (shown.current && !Object.is(shown.current.read(), shown.current.value)) draw(0);
    };
    // The model may have changed since the rendering.
    look();
    return playground.select((snapshot) => snapshot).subscribe(look);
  }, [playground]);
  return value;
}

/**
 * The model of a `<Playground>` or of the bare element, and the `ref` to give it. The model is
 * `undefined` until the element has made it, on the server, and while no element with the `ref` is
 * on the page; it follows the element when a change (of `language`, say) makes a new one.
 *
 *   const [playground, ref] = useElementPlayground();
 *   <Playground ref={ref} language="python" />
 */
export function useElementPlayground(): [
  playground: PlaygroundModel | undefined,
  ref: RefCallback<PaidiaPlaygroundElement>,
] {
  const [playground, setPlayground] = useState<PlaygroundModel | undefined>(undefined);
  const ref = useCallback((element: PaidiaPlaygroundElement | null) => {
    if (!element) return;
    const stop = follow(element, setPlayground);
    return () => {
      stop();
      setPlayground(undefined);
    };
  }, []);
  return [playground, ref];
}
