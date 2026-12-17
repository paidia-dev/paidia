// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `itemView(Component)` and `controlView(Component)` (docs/plan.md D124): a Preact component as
 * the view of an item kind (`defineItemView`) or of a control (`defineControl`'s `view`).
 *
 *   defineItemView({
 *     kind: "application/vnd.acme.chart+json",
 *     schema: schema.object({ points: schema.array(schema.number()) }),
 *     view: itemView(Chart),
 *   });
 *
 * The component is rendered with `createPortal` (Preact 11's own, as `preact/compat` makes one, without importing compat) by the wrapper component that owns the element
 * (`<Playground>`, `<PlaygroundOutput>`, `<PlaygroundItems>`, `<PlaygroundControl>`), into the
 * host the framework made in the element's light DOM: the site's contexts reach it and the site's
 * stylesheet styles it. A host no wrapper owns (a bare `<paidia-output>`) gets a root of its own,
 * and loses the contexts. Props are updated in place; the component unmounts when the view is
 * destroyed. The item is frozen and checked by its schema before the component sees it.
 */
import { type ComponentType, createElement, createPortal, Fragment, render } from "preact";
import type { BoundControl, ControlViewContext, Item, SiteItemCtx } from "@paidia/core/element";
import { ownerOf } from "./portals.ts";

/** What a view gives back to the framework. */
interface Handle<Item> {
  update(item: Item): void;
  destroy(): void;
}

let keys = 0;

/** Mounts `component` into `host` with `props`: through the owner's portal, else a root of its own. */
function mount<Props extends object>(
  host: HTMLElement,
  component: ComponentType<Props>,
): { render(props: Props): void; unmount(): void } {
  const owner = ownerOf(host.parentElement);
  if (owner) {
    // A key per host: a view that goes leaves the others where they are.
    const key = `paidia-view-${++keys}`;
    return {
      render(props) {
        owner.portals.set(
          host,
          createElement(Fragment, { key }, createPortal(createElement(component, props), host)),
        );
        owner.bump();
      },
      unmount() {
        owner.portals.delete(host);
        owner.bump();
      },
    };
  }
  return {
    render: (props) => render(createElement(component, props), host),
    unmount: () => render(null, host),
  };
}

/** An item as the view gets it: frozen, its data as the schema says. */
export type SiteItem<Data> = Readonly<Omit<Item, "data">> & { readonly data: Readonly<Data> };

/** The props of an item view's component. */
export interface ItemViewProps<Data = unknown, Ctx = SiteItemCtx> {
  /** The item, frozen: its data fits the schema the site gave. */
  item: SiteItem<Data>;
  /** The words, the links to the document and the item's actions (`SiteItemCtx`). */
  ctx: Ctx;
}

/** A Preact component as the view of an item kind: pass it to `defineItemView({ view })`. */
export function itemView<Data, Ctx = SiteItemCtx>(
  component: ComponentType<ItemViewProps<Data, Ctx>>,
): (host: HTMLElement, item: SiteItem<Data>, ctx: Ctx) => Handle<SiteItem<Data>> {
  return (host, item, ctx) => {
    const mounted = mount<ItemViewProps<Data, Ctx>>(host, component);
    mounted.render({ item, ctx });
    return {
      update: (next) => mounted.render({ item: next, ctx }),
      destroy: () => mounted.unmount(),
    };
  };
}

/** The props of a control view's component. */
export interface ControlViewProps<Control = BoundControl, Context = ControlViewContext> {
  /** The control bound to its playground: `state(t)`, `press(event)`, `subscribe`. */
  control: Control;
  /** The playground and the translator now. */
  context: Context;
  /** Counts the changes of the playground since the view was made: the component reads `control.state()` again. */
  version: number;
}

/** A Preact component as the `view` of a control (`defineControl({ view })`). */
export function controlView<Control = BoundControl, Context = ControlViewContext>(
  component: ComponentType<ControlViewProps<Control, Context>>,
): (host: HTMLElement, control: Control, context: Context) => { update(): void; destroy(): void } {
  return (host, control, context) => {
    let version = 0;
    const mounted = mount<ControlViewProps<Control, Context>>(host, component);
    mounted.render({ control, context, version });
    return {
      update: () => mounted.render({ control, context, version: ++version }),
      destroy: () => mounted.unmount(),
    };
  };
}
