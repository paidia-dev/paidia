// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The owners of a view's host (docs/plan.md D124). A view a site registers (an item view, a
 * control's view) draws into a host element the framework makes in the light DOM of the element's
 * own wrapper; `itemView(Component)` and `controlView(Component)` mount the component there with
 * `createPortal` of Preact 11's core (no `preact/compat`), rendered by the wrapper component that owns the element, so the site's
 * contexts (a theme, a router, a store) reach it. This file holds only what the wrapper
 * components need, so a page that uses no view does not carry the views' code.
 */
import type { ComponentChildren, RefObject, VNode } from "preact";
import { useLayoutEffect, useReducer } from "preact/hooks";

/** What an owner draws for each host it was given: a portal, by host. */
export interface Owner {
  readonly portals: Map<Element, ComponentChildren>;
  /** Draws again. */
  bump(): void;
}

const owners = new WeakMap<Element, Owner>();

/** The wrapper component that owns `element`, if one is mounted. */
export const ownerOf = (element: Element | null): Owner | undefined =>
  element ? owners.get(element) : undefined;

/**
 * Rendered by each wrapper component after its element: it draws the portals views asked for,
 * and says it is there so that a view mounts through it.
 */
export function Outlet(props: { owner: RefObject<Element | null> }): VNode | ComponentChildren {
  const [, draw] = useReducer<number, void>((n) => n + 1, 0);
  // In the commit, not after the paint: a view may be drawn before that, and would miss its owner.
  useLayoutEffect(() => {
    const element = props.owner.current;
    if (!element) return;
    const owner: Owner = { portals: new Map(), bump: () => draw() };
    owners.set(element, owner);
    return () => {
      if (owners.get(element) === owner) owners.delete(element);
    };
  }, [props.owner]);
  const owner = ownerOf(props.owner.current);
  return owner ? [...owner.portals.values()] : null;
}
