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
import { type Component, createApp, h, type ShallowRef, shallowRef, Teleport } from "vue";
import type {
  BoundControl,
  ControlViewContext,
  SiteItem,
  SiteItemCtx,
  SiteItemViewHandle,
} from "@paidia/core/element";
import { ownerOf } from "./portals.ts";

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

/** The props a Vue component takes: its instance's `$props`, or a function component's argument. */
type PropsOf<C> = C extends abstract new (
  ...args: never
) => { $props: infer P }
  ? P
  : C extends (props: infer P, ...rest: never) => unknown
    ? P
    : never;

/** The type of the prop `K` of a component, `Fallback` when it takes none. */
type PropOf<C, K extends string, Fallback> =
  PropsOf<C> extends { [P in K]?: infer T }
    ? [T] extends [undefined]
      ? Fallback
      : Exclude<T, undefined>
    : Fallback;

/** The data of the item a component's `item` prop takes, `unknown` when it takes none. */
type DataOf<C> =
  PropOf<C, "item", SiteItem<unknown>> extends { readonly data: Readonly<infer Data> }
    ? Data
    : unknown;

/**
 * A Vue component as the view of an item kind: pass it to `defineItemView({ view })`. The types
 * are the component's own: `defineItemView` refuses a component whose `item` takes other data than
 * the schema's.
 */
export function itemView<C extends Component>(
  component: C,
): (
  host: HTMLElement,
  item: PropOf<C, "item", SiteItem<unknown>>,
  ctx: PropOf<C, "ctx", SiteItemCtx>,
) => SiteItemViewHandle<DataOf<C>> {
  return (host, item, ctx) => {
    const mounted = mount<ItemViewProps<unknown, unknown>>(host, component, {
      item: item as SiteItem<unknown>,
      ctx,
    });
    return {
      update: (next) => {
        mounted.props.value = { item: next as SiteItem<unknown>, ctx };
      },
      destroy: () => mounted.unmount(),
    };
  };
}

/** A Vue component as the `view` of a control (`defineControl({ view })`). */
export function controlView<C extends Component>(
  component: C,
): (
  host: HTMLElement,
  control: PropOf<C, "control", BoundControl>,
  context: PropOf<C, "context", ControlViewContext>,
) => { update(): void; destroy(): void } {
  return (host, control, context) => {
    let version = 0;
    const mounted = mount<ControlViewProps<unknown, unknown>>(host, component, {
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
