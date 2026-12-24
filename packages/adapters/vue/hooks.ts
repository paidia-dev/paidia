// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Composables over the model of a playground (docs/plan.md D89, D154, D219). The model is any
 * playground: a `<Playground>`'s `playground`, `createPlayground()`'s or `createModel()`'s. Its
 * snapshot is an external store; these keep a ref of the part read.
 */
import {
  type ComputedRef,
  computed,
  type MaybeRefOrGetter,
  type Ref,
  shallowRef,
  toValue,
  watch,
} from "vue";
import type {
  PaidiaPlaygroundElement,
  PlaygroundModel,
  PlaygroundSnapshot,
} from "@paidia/core/element";
import { follow, read, type Selectable } from "./generated/host.ts";

export type { Selectable } from "./generated/host.ts";

/**
 * The model's snapshot, or the part `pick` returns (kept identical while that part does not
 * change), as a computed ref typed by that model's snapshot; `undefined` while there is no model.
 * `playground` may be a ref or a getter; what `pick` reads of the component (a prop, a ref) is
 * followed too. The subscription ends with the scope.
 */
export function usePlaygroundState<S = PlaygroundSnapshot>(
  playground: MaybeRefOrGetter<Selectable<S> | null | undefined>,
): ComputedRef<S | undefined>;
export function usePlaygroundState<T, S = PlaygroundSnapshot>(
  playground: MaybeRefOrGetter<Selectable<S> | null | undefined>,
  pick: (snapshot: S) => T,
): ComputedRef<T | undefined>;
export function usePlaygroundState<T, S>(
  playground: MaybeRefOrGetter<Selectable<S> | null | undefined>,
  pick?: (snapshot: S) => T,
): ComputedRef<T | S | undefined> {
  /** Counts the changes of the model: the ref reads the model again after each. */
  const changes = shallowRef(0);
  watch(
    () => toValue(playground),
    (model, _before, onCleanup) => {
      if (!model) return;
      const whole = model.select((snapshot) => snapshot);
      onCleanup(whole.subscribe(() => void changes.value++));
    },
    { immediate: true, flush: "sync" },
  );
  return computed<T | S | undefined>((kept) => {
    void changes.value;
    const model = toValue(playground);
    return model ? read(model, pick, kept) : undefined;
  });
}

/** What a template ref holds: the element, or a wrapper component's instance, which exposes it as `element`. */
export type ElementSource =
  | PaidiaPlaygroundElement
  | { element?: PaidiaPlaygroundElement | null; $el?: unknown }
  | null
  | undefined;

/** The element of a template ref: the ref's own, or the one its component exposes. */
function elementOf(source: ElementSource): PaidiaPlaygroundElement | undefined {
  if (!source) return undefined;
  const element = "localName" in source ? source : (source.element ?? source.$el);
  return typeof element === "object" && element !== null && "localName" in element
    ? (element as PaidiaPlaygroundElement)
    : undefined;
}

/**
 * The model of a `<Playground>` or of the bare element that `source`, a template ref, holds. It is
 * `undefined` until the element has made it, on the server, and while the ref holds no element; it
 * follows the element when a change (of `language`, say) makes a new one.
 */
export function useElementPlayground(
  source: MaybeRefOrGetter<ElementSource>,
): Readonly<Ref<PlaygroundModel | undefined>> {
  const playground = shallowRef<PlaygroundModel>();
  watch(
    () => elementOf(toValue(source)),
    (element, _before, onCleanup) => {
      playground.value = undefined;
      if (!element) return;
      onCleanup(
        follow(element, (model) => {
          playground.value = model;
        }),
      );
    },
    { immediate: true, flush: "post" },
  );
  return playground;
}
