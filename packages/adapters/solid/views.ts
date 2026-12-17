// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `itemView(Component)` and `controlView(Component)` (docs/plan.md D124): a Solid component as the
 * view of an item kind (`defineItemView`) or of a control (`defineControl`'s `view`).
 *
 *   defineItemView({
 *     kind: "application/vnd.acme.chart+json",
 *     schema: schema.object({ points: schema.array(schema.number()) }),
 *     view: itemView(Chart),
 *   });
 *
 * The component gets the props `item` and `ctx` (controls: `control`, `context` and `version`),
 * as getters over a signal, so an update changes what it reads in place. It is rendered through
 * a root under the wrapper component that owns the element, into the host the framework
 * made in the element's light DOM: the app's contexts reach it and the site's stylesheet styles
 * it. A host no wrapper owns (a bare `<paidia-output>`) gets a root of its own. The component is
 * disposed when the view is destroyed. The item is frozen and checked by its schema first.
 */
import { createComponent, createSignal, type Component } from "solid-js";
import { render, type JSX } from "@solidjs/web";
import type { BoundControl, ControlViewContext, Item, SiteItemCtx } from "@paidia/core/element";
import { ownerOf } from "./portals.ts";

/** An item as the view gets it: frozen, its data as the schema says. */
export type SiteItem<Data> = Readonly<Omit<Item, "data">> & { readonly data: Readonly<Data> };

/** The props of an item view's component. */
export interface ItemViewProps<Data = unknown, Ctx = SiteItemCtx> {
  item: SiteItem<Data>;
  ctx: Ctx;
}

/** The props of a control view's component. */
export interface ControlViewProps<Control = BoundControl, Context = ControlViewContext> {
  /** The control bound to its playground: `state(t)`, `press(event)`, `subscribe`. */
  control: Control;
  context: Context;
  /** Counts the changes of the playground since the view was made: read `control.state()` again. */
  version: number;
}

/** Mounts `component` into `host`: through the owner, else a root of its own. */
function mount<Props extends object>(
  host: HTMLElement,
  component: Component<Props>,
  first: Props,
): { set(next: Props): void; destroy(): void } {
  const [state, setState] = createSignal<{ props: Props }>({ props: first });
  // Getters over the signal: an update changes what the component reads, not the component.
  const reactive = {} as Props;
  for (const key of Object.keys(first))
    Object.defineProperty(reactive, key, {
      enumerable: true,
      get: () => state().props[key as keyof Props],
    });
  const draw = (): JSX.Element => createComponent(component as Component<object>, reactive);
  const set = (next: Props) => void setState({ props: next });
  const owner = ownerOf(host.parentElement);
  if (owner) {
    owner.add({ host, render: draw });
    return { set, destroy: () => owner.remove(host) };
  }
  const dispose = render(draw, host);
  return { set, destroy: dispose };
}

/** A Solid component as the view of an item kind: pass it to `defineItemView({ view })`. */
export function itemView<Data, Ctx = SiteItemCtx>(
  component: Component<ItemViewProps<Data, Ctx>>,
): (
  host: HTMLElement,
  item: SiteItem<Data>,
  ctx: Ctx,
) => { update(item: SiteItem<Data>): void; destroy(): void } {
  return (host, item, ctx) => {
    const mounted = mount<ItemViewProps<Data, Ctx>>(host, component, { item, ctx });
    return { update: (next) => mounted.set({ item: next, ctx }), destroy: mounted.destroy };
  };
}

/** A Solid component as the `view` of a control (`defineControl({ view })`). */
export function controlView<Control = BoundControl, Context = ControlViewContext>(
  component: Component<ControlViewProps<Control, Context>>,
): (host: HTMLElement, control: Control, context: Context) => { update(): void; destroy(): void } {
  return (host, control, context) => {
    let version = 0;
    const mounted = mount<ControlViewProps<Control, Context>>(host, component, {
      control,
      context,
      version,
    });
    return {
      update: () => mounted.set({ control, context, version: ++version }),
      destroy: mounted.destroy,
    };
  };
}
