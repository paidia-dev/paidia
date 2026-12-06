// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The owners of a view's host (docs/plan.md D124). A view a site registers (an item view, a
 * control's view) draws into a host element the framework made in the light DOM of the element's
 * own wrapper. `itemView(Component)` and `controlView(Component)` create the component there with
 * `createComponent`, given the app's `EnvironmentInjector` and the wrapper component's own
 * injector as its `elementInjector`, so the site's providers and the template's own scope (a
 * parent's `provide`rs) reach it.
 */
import { DestroyRef, EnvironmentInjector, inject, Injector } from "@angular/core";

/** The injectors of the wrapper component that owns an element. */
export interface Owner {
  readonly environment: EnvironmentInjector;
  readonly injector: Injector;
}

const owners = new WeakMap<Element, Owner>();

/** The wrapper component that owns `element`, if one is alive. */
export const ownerOf = (element: Element | null): Owner | undefined =>
  element ? owners.get(element) : undefined;

/** Called in a wrapper component's constructor: `element` is owned by this component until it is destroyed. */
export function ownElement(element: Element): void {
  const owner: Owner = { environment: inject(EnvironmentInjector), injector: inject(Injector) };
  owners.set(element, owner);
  inject(DestroyRef).onDestroy(() => {
    if (owners.get(element) === owner) owners.delete(element);
  });
}
