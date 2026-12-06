// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Hosts a view the site wrote (docs/plan.md D124). The view's host is an element in the light
 * DOM of the pane's element, slotted into the pane where the item goes, so the site's own
 * stylesheet, and the framework component its wrapper mounts there, reach what the view draws.
 * The view gets a narrow context (the words, the links, the item's actions) and a frozen item
 * the kernel checked; never the catalogue, a renderer or the kernel's settings. What the view
 * throws is said in the console and never breaks the pane: a view that cannot be made is drawn
 * the built-in way.
 */
import type { Item } from "../../protocol/index.ts";
import { h } from "../dom.ts";
import type { ItemCtx, ItemView, SiteItemCtx } from "./types.ts";

let counter = 0;

type SiteView = (host: HTMLElement, item: Item, ctx: SiteItemCtx) => ItemView;

export async function mountSiteView(
  owner: HTMLElement,
  body: HTMLElement,
  item: Item,
  ctx: ItemCtx,
  view: unknown,
): Promise<ItemView> {
  const name = `pg-site-${++counter}`;
  const light = h("div", { slot: name, "data-pg-item": item.kind });
  const narrow: SiteItemCtx = {
    get language() {
      return ctx.language;
    },
    get translator() {
      return ctx.translator;
    },
    get linker() {
      return ctx.linker;
    },
    get act() {
      return ctx.act;
    },
  };
  owner.append(light);
  body.replaceChildren(h("slot", { name }));
  let made: ItemView;
  try {
    made = (view as SiteView)(light, item, narrow);
  } catch (error) {
    console.error(`the item view of ${item.kind} threw while it was made:`, error);
    light.remove();
    body.replaceChildren();
    return (await import("./view-frame.ts")).default(body, item, ctx);
  }
  let gone = false;
  return {
    update(next) {
      if (gone) return;
      try {
        made.update(next);
      } catch (error) {
        console.error(`the item view of ${item.kind} threw in update():`, error);
      }
    },
    destroy() {
      if (gone) return;
      gone = true;
      try {
        made.destroy();
      } catch (error) {
        console.error(`the item view of ${item.kind} threw in destroy():`, error);
      }
      light.remove();
    },
  };
}
