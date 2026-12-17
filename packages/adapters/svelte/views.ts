// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `itemView(Component)` and `controlView(Component)` (docs/plan.md D124): a Svelte 5 component as
 * the view of an item kind (`defineItemView`) or of a control (`defineControl`'s `view`).
 *
 *   defineItemView({
 *     kind: "application/vnd.acme.chart+json",
 *     schema: schema.object({ points: schema.array(schema.number()) }),
 *     view: itemView(Chart),
 *   });
 *
 * The component is mounted with `mount` into the host the framework made in the element's light
 * DOM, given the contexts of the wrapper component that owns the element, so the app's
 * `setContext` values reach it and the site's stylesheet styles it. A host no wrapper owns (a bare
 * `<paidia-output>`) is mounted without contexts. Its props read through `createSubscriber`, so
 * an update changes what the component reads in place; it unmounts when the view is destroyed.
 * The item is frozen and checked by its schema first. The component takes the props `item` and
 * `ctx` (controls: `control`, `context` and `version`).
 */
import { type Component, mount, unmount } from "svelte";
import { createSubscriber } from "svelte/reactivity";
import type { BoundControl, ControlViewContext, Item, SiteItemCtx } from "@paidia/core/element";
import { contextsOf } from "./portals.ts";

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

/** Props whose reads are tracked: `set` changes them in place. */
function reactive<Props extends object>(first: Props): { props: Props; set(next: Props): void } {
  let current = first;
  let notify: (() => void) | undefined;
  const subscribe = createSubscriber((update) => {
    notify = update;
    return () => {
      notify = undefined;
    };
  });
  const props = {} as Props;
  for (const key of Object.keys(first))
    Object.defineProperty(props, key, {
      enumerable: true,
      get() {
        subscribe();
        return current[key as keyof Props];
      },
    });
  return {
    props,
    set(next) {
      current = next;
      notify?.();
    },
  };
}

function mountInto<Props extends object>(
  host: HTMLElement,
  component: Component<Props>,
  first: Props,
): { set(next: Props): void; destroy(): void } {
  const { props, set } = reactive(first);
  const contexts = contextsOf(host.parentElement);
  const instance = mount(component as Component<Record<string, unknown>>, {
    target: host,
    props: props as Record<string, unknown>,
    ...(contexts ? { context: new Map(contexts) } : {}),
  });
  return { set, destroy: () => void unmount(instance) };
}

/** A Svelte component as the view of an item kind: pass it to `defineItemView({ view })`. */
export function itemView<Data, Ctx = SiteItemCtx>(
  component: Component<ItemViewProps<Data, Ctx>>,
): (
  host: HTMLElement,
  item: SiteItem<Data>,
  ctx: Ctx,
) => { update(item: SiteItem<Data>): void; destroy(): void } {
  return (host, item, ctx) => {
    const mounted = mountInto<ItemViewProps<Data, Ctx>>(host, component, { item, ctx });
    return { update: (next) => mounted.set({ item: next, ctx }), destroy: mounted.destroy };
  };
}

/** A Svelte component as the `view` of a control (`defineControl({ view })`). */
export function controlView<Control = BoundControl, Context = ControlViewContext>(
  component: Component<ControlViewProps<Control, Context>>,
): (host: HTMLElement, control: Control, context: Context) => { update(): void; destroy(): void } {
  return (host, control, context) => {
    let version = 0;
    const mounted = mountInto<ControlViewProps<Control, Context>>(host, component, {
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
