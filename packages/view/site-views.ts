// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The site's item views, by kind (docs/plan.md D124): the one list. `defineItemView` adds to it
 * after its checks (`define-item-view.ts`); the item's frame and the site's view read it. A module
 * of its own, so a page that draws an output loads the list without the checks.
 */
import type { Item, Schema } from "../protocol/index.ts";
import type { ItemView, SiteItemCtx } from "./items/types.ts";

/** A view as `defineItemView` keeps it: checked, and frozen with its members. */
export interface SiteViewSpec {
  readonly kind: string;
  readonly schema: Schema<unknown>;
  readonly view: (host: HTMLElement, item: Item, ctx: SiteItemCtx) => ItemView;
}

/** Written only by `defineItemView`. */
export const views: Map<string, SiteViewSpec> = new Map();

/** The site's views, by kind, as the framework reads them. */
export const siteViews: ReadonlyMap<string, SiteViewSpec> = views;
