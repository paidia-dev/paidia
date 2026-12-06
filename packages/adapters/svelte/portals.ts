// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The owners of a view's host (docs/plan.md D124). A view a site registers (an item view, a
 * control's view) draws into a host element the framework makes in the light DOM of the element's
 * own wrapper. `itemView(Component)` and `controlView(Component)` mount the component there with
 * Svelte's `mount`, given the contexts of the wrapper component that owns the element
 * (`getAllContexts()`), so the app's `setContext` values reach it.
 */
const owners = new WeakMap<Element, ReadonlyMap<unknown, unknown>>();

/** The contexts of the wrapper component that owns `element`, if one is mounted. */
export const contextsOf = (element: Element | null): ReadonlyMap<unknown, unknown> | undefined =>
  element ? owners.get(element) : undefined;

/** Says `element` is owned by a component with these contexts; returns the way to undo it. */
export function adopt(element: Element, contexts: ReadonlyMap<unknown, unknown>): () => void {
  owners.set(element, contexts);
  return () => {
    if (owners.get(element) === contexts) owners.delete(element);
  };
}
