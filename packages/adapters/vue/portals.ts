// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The owners of a view's host (docs/plan.md D124). A view a site registers (an item view, a
 * control's view) draws into a host element the framework makes in the light DOM of the element's
 * own wrapper; `itemView(Component)` and `controlView(Component)` mount the component there
 * through `<Teleport>`, rendered by the wrapper component that owns the element, so the app's
 * `provide`d values, plugins and global components reach it. This file holds only what the
 * wrapper components need.
 */
import { shallowReactive, type VNode } from "vue";

/** What an owner draws for each host it was given: the vnode of a teleport, made at each render. */
export type Portals = Map<Element, () => VNode>;

const owners = new WeakMap<Element, Portals>();

/** The portals of the wrapper component that owns `element`, if one is mounted. */
export const ownerOf = (element: Element | null): Portals | undefined =>
  element ? owners.get(element) : undefined;

/** A wrapper component's portals: reactive, so it renders again when a view comes or goes. */
export const newPortals = (): Portals => shallowReactive(new Map<Element, () => VNode>());

/** Says `element` is owned by a component that draws `portals`; returns the way to undo it. */
export function adopt(element: Element | null | undefined, portals: Portals): () => void {
  if (!element) return () => {};
  owners.set(element, portals);
  return () => {
    if (owners.get(element) === portals) owners.delete(element);
  };
}

/** The vnodes of every portal, in the order they were added. */
export const drawPortals = (portals: Portals): VNode[] =>
  [...portals.values()].map((draw) => draw());
