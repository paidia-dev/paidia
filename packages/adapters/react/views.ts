// SPDX-License-Identifier: MIT OR Apache-2.0
"use client";
/**
 * `itemView(Component)` and `controlView(Component)` (docs/plan.md D124): a React component as
 * the view of an item kind (`defineItemView`) or of a control (`defineControl`'s `view`).
 *
 *   defineItemView({
 *     kind: "application/vnd.acme.chart+json",
 *     schema: schema.object({ points: schema.array(schema.number()) }),
 *     view: itemView(Chart),
 *   });
 *
 * The component is rendered with `createPortal` by the wrapper component that owns the element
 * (`<Playground>`, `<PlaygroundOutput>`, `<PlaygroundItems>`, `<PlaygroundControl>`), into the
 * host the framework made in the element's light DOM: the site's contexts reach it and the site's
 * stylesheet styles it. A host no wrapper owns (a bare `<paidia-output>`) gets a root of its own,
 * and loses the contexts. React hydrates a server's page in its own time: a view drawn before the
 * wrapper is there is mounted again through it once it is. Props are updated in place; the
 * component unmounts when the view is destroyed. The item is frozen and checked by its schema
 * before the component sees it.
 */
import { type ComponentType, createElement } from "react";
import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import type {
  BoundControl,
  ControlViewContext,
  SiteItem,
  SiteItemCtx,
  SiteItemViewHandle,
} from "@paidia/core/element";
import { ownerOf, whenOwned } from "./portals.ts";

let keys = 0;

/** Mounts `component` into `host` with `props`: through the owner's portal, else a root of its own. */
function mount<Props extends object>(
  host: HTMLElement,
  component: ComponentType<Props>,
): { render(props: Props): void; unmount(): void } {
  const key = `paidia-view-${++keys}`;
  const element = host.parentElement;
  let owner = ownerOf(element);
  let root: Root | undefined;
  /** The last props; none once the view is gone. */
  let shown: Props | undefined;
  const draw = () => {
    if (!shown) return;
    const node = createElement(component, shown);
    if (owner) {
      owner.portals.set(host, createPortal(node, host, key));
      owner.bump();
    } else {
      root ??= createRoot(host);
      root.render(node);
    }
  };
  const leaveRoot = () => {
    root?.unmount();
    root = undefined;
  };
  // Told in an effect, where React lets no root be unmounted: the move is right after it.
  const move = () => {
    leaveRoot();
    owner = ownerOf(element);
    draw();
  };
  const stop = owner || !element ? undefined : whenOwned(element, () => void queueMicrotask(move));
  return {
    render(props) {
      shown = props;
      draw();
    },
    unmount() {
      shown = undefined;
      stop?.();
      leaveRoot();
      owner?.portals.delete(host);
      owner?.bump();
    },
  };
}

/** The props of an item view's component. */
export interface ItemViewProps<Data = unknown, Ctx = SiteItemCtx> {
  /** The item, frozen: its data fits the schema the site gave. */
  item: SiteItem<Data>;
  /** The words, the links to the document and the item's actions (`SiteItemCtx`). */
  ctx: Ctx;
}

/** A React component as the view of an item kind: pass it to `defineItemView({ view })`. */
export function itemView<Data, Ctx = SiteItemCtx>(
  component: ComponentType<ItemViewProps<Data, Ctx>>,
): (host: HTMLElement, item: SiteItem<Data>, ctx: Ctx) => SiteItemViewHandle<Data> {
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

/** A React component as the `view` of a control (`defineControl({ view })`). */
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
