// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `itemView(Component)` and `controlView(Component)` (docs/plan.md D124): an Angular component as
 * the view of an item kind (`defineItemView`) or of a control (`defineControl`'s `view`).
 *
 *   defineItemView({
 *     kind: "application/vnd.acme.chart+json",
 *     schema: schema.object({ points: schema.array(schema.number()) }),
 *     view: itemView(ChartComponent),
 *   });
 *
 * The component needs the signal inputs `item` and `ctx` (controls: `control`, `context` and
 * `version`). It is created with `createComponent` on the host the framework made in the
 * element's light DOM (`hostElement`), with the app's `EnvironmentInjector` and the injector of the
 * wrapper component that owns the element as its `elementInjector`, so the site's providers
 * reach it and the site's stylesheet styles it. Inputs are set in place with `setInput`; the
 * component is destroyed with the view. The item is frozen and checked by its schema first.
 *
 * A host no wrapper owns (a bare `<paidia-output>`) has no Angular injector to create a
 * component with: the view refuses, says so in the console, and the item is drawn the built-in
 * way. Use the wrapper's component.
 */
import {
  ApplicationRef,
  type ComponentRef,
  createComponent,
  type InputSignal,
  type Type,
} from "@angular/core";
import type { BoundControl, ControlViewContext, Item, SiteItemCtx } from "@paidia/core/element";
import { ownerOf } from "./portals.ts";

/** An item as the view gets it: frozen, its data as the schema says. */
export type SiteItem<Data> = Readonly<Omit<Item, "data">> & { readonly data: Readonly<Data> };

/** The inputs of an item view's component, as signal inputs. */
export interface ItemViewInputs<Data = unknown, Ctx = SiteItemCtx> {
  readonly item: InputSignal<SiteItem<Data>>;
  readonly ctx: InputSignal<Ctx>;
}

/** The inputs of a control view's component. */
export interface ControlViewInputs<Control = BoundControl, Context = ControlViewContext> {
  /** The control bound to its playground: `state(t)`, `press(event)`, `subscribe`. */
  readonly control: InputSignal<Control>;
  readonly context: InputSignal<Context>;
  /** Counts the changes of the playground since the view was made: read `control.state()` again. */
  readonly version: InputSignal<number>;
}

function mount<Component>(
  host: HTMLElement,
  component: Type<Component>,
  inputs: Record<string, unknown>,
): { set(next: Record<string, unknown>): void; destroy(): void } {
  const owner = ownerOf(host.parentElement);
  if (!owner)
    throw new TypeError(
      "itemView and controlView mount in a wrapper's component (<Playground>, <PlaygroundOutput>, <PlaygroundItems>, <PlaygroundControl>): a bare element has no Angular injector",
    );
  const ref: ComponentRef<Component> = createComponent(component, {
    hostElement: host,
    environmentInjector: owner.environment,
    elementInjector: owner.injector,
  });
  const set = (next: Record<string, unknown>) => {
    for (const [name, value] of Object.entries(next)) ref.setInput(name, value);
  };
  set(inputs);
  owner.environment.get(ApplicationRef).attachView(ref.hostView);
  return { set, destroy: () => ref.destroy() };
}

/** An Angular component as the view of an item kind: pass it to `defineItemView({ view })`. */
export function itemView<Data, Ctx = SiteItemCtx>(
  component: Type<{ item: InputSignal<SiteItem<Data>> } & { ctx: InputSignal<Ctx> }>,
): (
  host: HTMLElement,
  item: SiteItem<Data>,
  ctx: Ctx,
) => { update(item: SiteItem<Data>): void; destroy(): void } {
  return (host, item, ctx) => {
    const mounted = mount(host, component, { item, ctx });
    return { update: (next) => mounted.set({ item: next }), destroy: mounted.destroy };
  };
}

/** An Angular component as the `view` of a control (`defineControl({ view })`). */
export function controlView<Control = BoundControl, Context = ControlViewContext>(
  component: Type<ControlViewInputs<Control, Context>>,
): (host: HTMLElement, control: Control, context: Context) => { update(): void; destroy(): void } {
  return (host, control, context) => {
    let version = 0;
    const mounted = mount(host, component, { control, context, version });
    return {
      update: () => mounted.set({ version: ++version }),
      destroy: mounted.destroy,
    };
  };
}
