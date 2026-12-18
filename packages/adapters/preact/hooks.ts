// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Hooks over the model of a playground (docs/plan.md D87, D154). The model is any playground: a
 * `<Playground>`'s `playground`, `createPlayground()`'s or `createModel()`'s. Its snapshot is an
 * external store; these re-render when the part read changes.
 */
import type { RefObject } from "preact";
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "preact/hooks";
import type {
  PaidiaPlaygroundElement,
  PlaygroundModel,
  PlaygroundSnapshot,
} from "@paidia/core/element";

/**
 * What the hooks read of a model: `select()`, typed by the model's snapshot `S`. Every model has
 * it: a `<Playground>`'s and `createPlayground()`'s give a `PlaygroundSnapshot`, `createModel()`'s
 * the core's keys, and each feature's as optional (D117).
 */
export interface Selectable<S> {
  select<T>(pick: (snapshot: S) => T): { get(): T; subscribe(listener: () => void): () => void };
}

/**
 * The model's snapshot, or the part `pick` returns (kept identical while that part does not
 * change), typed by that model's snapshot; `undefined` while there is no model.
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
  const latest = useRef(pick);
  latest.current = pick;
  const [, update] = useReducer((n: number) => n + 1, 0);
  const selection = useRef<{ of: unknown; get: () => unknown } | undefined>(undefined);
  if (selection.current?.of !== playground)
    selection.current = {
      of: playground,
      get: playground
        ? playground.select((s) => (latest.current ? latest.current(s) : s)).get
        : () => undefined,
    };
  useLayoutEffect(() => {
    if (!playground) return;
    const watched = playground.select((s) => (latest.current ? latest.current(s) : s));
    selection.current = { of: playground, get: watched.get };
    update(0);
    return watched.subscribe(() => update(0));
  }, [playground]);
  return selection.current?.get() as T | S | undefined;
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
