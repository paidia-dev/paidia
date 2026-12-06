// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The owners of a view's host (docs/plan.md D124). A view a site registers (an item view, a
 * control's view) draws into a host element the framework makes in the light DOM of the element's
 * own wrapper. `itemView(Component)` and `controlView(Component)` mount the component there
 * through `<Portal mount>`, rendered by the wrapper component that owns the element, so the
 * app's contexts reach it.
 */
import type { JSX } from "@solidjs/web";

/** A view an owner draws: its host, and the portal's content. */
export interface Entry {
  readonly host: Element;
  render(): JSX.Element;
}

/** What a wrapper component offers the views of its element. */
export interface Owner {
  add(entry: Entry): void;
  remove(host: Element): void;
}

const owners = new WeakMap<Element, Owner>();

/** The wrapper component that owns `element`, if one is mounted. */
export const ownerOf = (element: Element | null): Owner | undefined =>
  element ? owners.get(element) : undefined;

/** Says `element` is owned by a component with this owner; returns the way to undo it. */
export function adopt(element: Element, owner: Owner): () => void {
  owners.set(element, owner);
  return () => {
    if (owners.get(element) === owner) owners.delete(element);
  };
}
