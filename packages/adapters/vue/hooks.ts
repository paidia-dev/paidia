// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Composables over the model of a playground (docs/plan.md D89). The model's
 * snapshot is an external store; these keep a `ShallowRef` of the part read.
 */
import { type MaybeRefOrGetter, onMounted, shallowRef, toValue, watch } from "vue";
import type { Ref, ShallowRef } from "vue";
import type {
  PaidiaPlaygroundElement,
  PlaygroundModel,
  PlaygroundSnapshot,
} from "../../element/generated/elements.ts";

/**
 * The model's snapshot, or the part `pick` returns (kept identical while that
 * part does not change), as a `ShallowRef`; `undefined` while there is no model.
 * `playground` may be a ref or a getter; the subscription ends with the scope.
 */
export function usePlaygroundState(
  playground: MaybeRefOrGetter<PlaygroundModel | null | undefined>,
): Readonly<ShallowRef<PlaygroundSnapshot | undefined>>;
export function usePlaygroundState<T>(
  playground: MaybeRefOrGetter<PlaygroundModel | null | undefined>,
  pick: (snapshot: PlaygroundSnapshot) => T,
): Readonly<ShallowRef<T | undefined>>;
export function usePlaygroundState<T>(
  playground: MaybeRefOrGetter<PlaygroundModel | null | undefined>,
  pick?: (snapshot: PlaygroundSnapshot) => T,
): Readonly<ShallowRef<T | PlaygroundSnapshot | undefined>> {
  const state = shallowRef<T | PlaygroundSnapshot | undefined>(undefined);
  watch(
    () => toValue(playground),
    (model, _before, onCleanup) => {
      if (!model) {
        state.value = undefined;
        return;
      }
      const selection = model.select((s) => (pick ? pick(s) : s));
      state.value = selection.get();
      onCleanup(selection.subscribe(() => (state.value = selection.get())));
    },
    { immediate: true, flush: "sync" },
  );
  return state;
}

/** What a template ref holds: the element, or a wrapper component's instance, which exposes it as `element`. */
type ElementSource =
  | PaidiaPlaygroundElement
  | { element?: PaidiaPlaygroundElement | null; $el?: unknown }
  | null
  | undefined;

/**
 * The model of a `<Playground>` once its element has made it; `undefined`
 * before, and on the server. `source` is a template ref of the component or of
 * the bare element.
 */
export function useElementPlayground(
  source: MaybeRefOrGetter<ElementSource>,
): Readonly<Ref<PlaygroundModel | undefined>> {
  const playground = shallowRef<PlaygroundModel | undefined>(undefined);
  const mounted = shallowRef(false);
  onMounted(() => {
    mounted.value = true;
  });
  watch(
    [() => toValue(source), mounted] as const,
    ([value, isMounted], _before, onCleanup) => {
      if (!isMounted || !value) return;
      const el = ("localName" in value ? value : (value.element ?? value.$el)) as
        | PaidiaPlaygroundElement
        | null
        | undefined;
      if (!el || typeof el !== "object" || !("localName" in el)) return;
      let current = true;
      onCleanup(() => {
        current = false;
      });
      // The element may not be defined yet: its `ready` is there once it is.
      void customElements
        .whenDefined(el.localName)
        .then(() => el.ready)
        .then(() => {
          if (current) playground.value = el.playground as PlaygroundModel | undefined;
        });
    },
    { immediate: true },
  );
  return playground;
}
