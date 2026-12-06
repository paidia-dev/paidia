// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `itemView(Component)` and `controlView(Component)` (docs/plan.md D124): a Vue component as the
 * view of an item kind (`defineItemView`) or of a control (`defineControl`'s `view`).
 *
 *   defineItemView({
 *     kind: "application/vnd.acme.chart+json",
 *     schema: schema.object({ points: schema.array(schema.number()) }),
 *     view: itemView(Chart),
 *   });
 *
 * The component gets the props `item` and `ctx` (controls: `control`, `context` and `version`),
 * is teleported by the wrapper component that owns the element (`<Playground>`,
 * `<PlaygroundOutput>`, `<PlaygroundItems>`, `<PlaygroundControl>`) into the host the framework
 * made in the element's light DOM, so the app's `provide`d values and plugins reach it and the
 * site's stylesheet styles it. A host no wrapper owns (a bare `<paidia-output>`) gets an app of
 * its own, without the page's app context. Props are updated in place; the component unmounts
 * when the view is destroyed. The item is frozen and checked by its schema first.
 */
import { type Component, createApp, h, type Raw, type ShallowRef, shallowRef, Teleport } from "vue";
import type { Item } from "../../element/generated/elements.ts";
import { ownerOf } from "./portals.ts";

/** An item as the view gets it: frozen, its data as the schema says. */
export type SiteItem<Data> = Readonly<Omit<Item, "data">> & { readonly data: Readonly<Data> };

/** The props of an item view's component. */
export interface ItemViewProps<Data = unknown, Ctx = unknown> {
  item: SiteItem<Data>;
  ctx: Ctx;
}

/** The props of a control view's component. */
export interface ControlViewProps<Control = unknown, Context = unknown> {
  /** The control bound to its playground: `state(t)`, `press(event)`, `subscribe`. */
  control: Control;
  context: Context;
  /** Counts the changes of the playground since the view was made: read `control.state()` again. */
  version: number;
}

let keys = 0;

/** Mounts `component` into `host`: through the owner's teleport, else an app of its own. */
function mount<Props extends object>(
  host: HTMLElement,
  component: Component,
  first: Props,
): { props: ShallowRef<Props>; unmount(): void } {
  const props = shallowRef(first) as ShallowRef<Props>;
  const owner = ownerOf(host.parentElement);
  if (owner) {
    // A key per host: a view that goes leaves the others where they are.
    const key = `paidia-view-${++keys}`;
    owner.set(host, () =>
      h(Teleport, { to: host, key }, [h(component, props.value as Record<string, unknown>)]),
    );
    return { props, unmount: () => void owner.delete(host) };
  }
  const app = createApp({ render: () => h(component, props.value as Record<string, unknown>) });
  app.mount(host);
  return { props, unmount: () => app.unmount() };
}

/** A Vue component as the view of an item kind: pass it to `defineItemView({ view })`. */
export function itemView<Data, Ctx = unknown>(
  component: Raw<Component>,
): (
  host: HTMLElement,
  item: SiteItem<Data>,
  ctx: Ctx,
) => { update(item: SiteItem<Data>): void; destroy(): void } {
  return (host, item, ctx) => {
    const mounted = mount<ItemViewProps<Data, Ctx>>(host, component, { item, ctx });
    return {
      update: (next) => {
        mounted.props.value = { item: next, ctx };
      },
      destroy: () => mounted.unmount(),
    };
  };
}

/** A Vue component as the `view` of a control (`defineControl({ view })`). */
export function controlView<Control, Context>(
  component: Raw<Component>,
): (host: HTMLElement, control: Control, context: Context) => { update(): void; destroy(): void } {
  return (host, control, context) => {
    let version = 0;
    const mounted = mount<ControlViewProps<Control, Context>>(host, component, {
      control,
      context,
      version,
    });
    return {
      update: () => {
        mounted.props.value = { control, context, version: ++version };
      },
      destroy: () => mounted.unmount(),
    };
  };
}
