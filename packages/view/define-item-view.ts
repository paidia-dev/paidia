// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `defineItemView` (docs/plan.md D124): the site draws one of its own item kinds itself, in the
 * page, on the contract the framework's own views use (D126): `view(host, item, ctx)` draws
 * `item` into `host` and returns `{ update(item), destroy() }`.
 *
 *   defineItemView({
 *     kind: "application/vnd.acme.chart+json",
 *     schema: schema.object({ points: schema.array(schema.number()) }),
 *     view(host, item, ctx) {
 *       const chart = drawChart(host, item.data.points);
 *       return { update: (next) => chart.set(next.data.points), destroy: () => chart.remove() };
 *     },
 *   });
 *
 * What the site's view gets, and what it never gets:
 *
 * - Its own kinds only: `application/vnd.<package>.<name>+json`. A kind the framework draws,
 *   `text/html` and a name without a package are refused, as is a second view of one kind.
 * - A schema is required. The kernel checks every item's data against it and gives the view a
 *   frozen copy; an item that does not fit is drawn the built-in way, never by the view.
 * - Items from foreign code (a share link, another user's program) or from a foreign package
 *   never reach the view, and nor do items a page only holds in a snapshot.
 * - `host` is an element in the light DOM of the playground, slotted where the item goes, so the
 *   site's own stylesheet reaches it (a wrapper's `itemView(Component)` mounts a component there).
 *   Build nodes with `createElement` and `textContent` or the framework's own rendering; the
 *   framework offers no way to write markup (`toNodes` is the kernel's).
 * - `ctx` has the language id, the translator, the links to the document and the item's actions;
 *   not the catalogue, a renderer, a port or a setting, and no way to lower a sandbox switch.
 */
import { defineItemKind, siteItemView } from "../kernel/index.ts";
import { siteGate } from "./site-gate.ts";
import type { Item, Schema } from "../protocol/index.ts";
import type { ItemView, SiteItemCtx } from "./items/types.ts";

/** An item the view is given: frozen, its `data` as the schema says. */
export type SiteItem<T> = Readonly<Omit<Item, "data">> & { readonly data: Readonly<T> };

/** What a view gives back: it keeps the host current and cleans it up. */
export interface SiteItemViewHandle<T> extends Omit<ItemView, "update"> {
  /** The item changed, or something in `ctx` did: set only what differs. The item is frozen. */
  update(item: SiteItem<T>): void;
}

export interface ItemViewSpec<T> {
  /** `application/vnd.<package>.<name>+json`. */
  kind: string;
  /** Checks the item's data (`schema` of `paidia/items`); required. */
  schema: Schema<T>;
  /** Draws the item into `host`. */
  view(host: HTMLElement, item: SiteItem<T>, ctx: SiteItemCtx): SiteItemViewHandle<T>;
}

/** Registers a view for a kind of the site's own; a `TypeError` says what is refused. */
export function defineItemView<T>(spec: ItemViewSpec<T>): void {
  if (typeof spec !== "object" || spec === null)
    throw new TypeError("defineItemView: expected { kind, schema, view }");
  const { kind, schema, view } = spec;
  defineItemKind(kind, schema as Schema<unknown>, view);
  siteGate.check = siteItemView;
}

export type { ItemView, SiteItemCtx };
