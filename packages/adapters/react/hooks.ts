// SPDX-License-Identifier: MIT OR Apache-2.0
"use client";
/**
 * Hooks over the model of a playground (docs/plan.md D87). The model is the
 * element's `playground`; its snapshot is an external store, which
 * `useSyncExternalStore` reads.
 */
import { type RefObject, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type {
  PaidiaPlaygroundElement,
  PlaygroundModel,
  PlaygroundSnapshot,
} from "@paidia/core/element";

const nothing = { get: () => undefined, subscribe: () => () => {} };

/**
 * The model's snapshot, or the part `pick` returns (kept identical while that
 * part does not change); `undefined` while there is no model.
 */
export function usePlaygroundState(
  playground: PlaygroundModel | null | undefined,
): PlaygroundSnapshot | undefined;
export function usePlaygroundState<T>(
  playground: PlaygroundModel | null | undefined,
  pick: (snapshot: PlaygroundSnapshot) => T,
): T | undefined;
export function usePlaygroundState<T>(
  playground: PlaygroundModel | null | undefined,
  pick?: (snapshot: PlaygroundSnapshot) => T,
): T | PlaygroundSnapshot | undefined {
  const latest = useRef(pick);
  latest.current = pick;
  const selection = useMemo(
    () =>
      playground ? playground.select((s) => (latest.current ? latest.current(s) : s)) : nothing,
    [playground],
  );
  return useSyncExternalStore(selection.subscribe, selection.get, selection.get);
}

/** The model of a `<Playground>` once the element has made it; `undefined` before, and on the server. */
export function useElementPlayground(
  ref: RefObject<PaidiaPlaygroundElement | null>,
): PlaygroundModel | undefined {
  const [playground, setPlayground] = useState<PlaygroundModel | undefined>();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let current = true;
    // The element may not be defined yet: its `ready` is there once it is.
    void customElements
      .whenDefined(el.localName)
      .then(() => el.ready)
      .then(() => {
        if (current) setPlayground(el.playground as PlaygroundModel | undefined);
      });
    return () => {
      current = false;
    };
  }, [ref]);
  return playground;
}
