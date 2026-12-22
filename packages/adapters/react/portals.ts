// SPDX-License-Identifier: MIT OR Apache-2.0
"use client";
/**
 * The owners of a view's host (docs/plan.md D124). A view a site registers (an item view, a
 * control's view) draws into a host element the framework makes in the light DOM of the element's
 * own wrapper; `itemView(Component)` and `controlView(Component)` mount the component there with
 * `createPortal`, rendered by the wrapper component that owns the element, so the site's
 * contexts (a theme, a router, a store) reach it. This file holds only what the wrapper
 * components need, so a page that uses no view does not carry the views' code.
 */
import { type ReactNode, type RefObject, useEffect, useReducer } from "react";

/** What an owner draws for each host it was given: a portal, by host. */
export interface Owner {
  readonly portals: Map<Element, ReactNode>;
  /** Draws again. */
  bump(): void;
}

const owners = new WeakMap<Element, Owner>();

/** The views drawn before their element had an owner, by element: each is told once it has one. */
const early = new WeakMap<Element, Set<() => void>>();

/** Calls `tell` once a wrapper component owns `element`; returns the way to stop waiting. */
export function whenOwned(element: Element, tell: () => void): () => void {
  const views = early.get(element) ?? new Set();
  early.set(element, views.add(tell));
  return () => views.delete(tell);
}

/** The wrapper component that owns `element`, if one is mounted. */
export const ownerOf = (element: Element | null): Owner | undefined =>
  element ? owners.get(element) : undefined;

/**
 * Rendered by each wrapper component after its element: it draws the portals views asked for,
 * and says it is there so that a view mounts through it.
 */
export function Outlet(props: { owner: RefObject<Element | null> }): ReactNode {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const element = props.owner.current;
    if (!element) return;
    const owner: Owner = { portals: new Map(), bump };
    owners.set(element, owner);
    for (const tell of early.get(element) ?? []) tell();
    early.delete(element);
    return () => {
      if (owners.get(element) === owner) owners.delete(element);
    };
  }, [props.owner]);
  const owner = ownerOf(props.owner.current);
  return owner ? [...owner.portals.values()] : null;
}
