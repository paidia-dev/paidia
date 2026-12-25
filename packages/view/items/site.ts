// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Hosts a view the site wrote (docs/plan.md D124). The view's host is an element in the light
 * DOM of the pane's element, slotted into the pane where the item goes, so the site's own
 * stylesheet, and the framework component its wrapper mounts there, reach what the view draws.
 * The view gets a narrow context (the words, the links, the item's output and actions, a
 * feature's frozen API) and a frozen item the kernel checked; never the package index, a renderer or
 * the kernel's settings. What the view
 * throws is said in the console and never breaks the pane: a view that cannot be made is drawn
 * the built-in way.
 */
import type { Item } from "../../protocol/index.ts";
import { siteViews } from "../site-views.ts";
import { h } from "../dom.ts";
import type { ItemEnv } from "../item.ts";
import { FRAME_VIEW } from "./table.ts";
import type { ItemCtx, ItemView, SiteItemCtx } from "./types.ts";

let counter = 0;

type SiteView = (host: HTMLElement, item: Item, ctx: SiteItemCtx) => ItemView;

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
};

const warned = new Set<string>();
/** The kinds of which the console heard that a foreign item is kept from the site's view. */
const kept = new Set<string>();

/**
 * The site's view for `item` and the item it may see, or nothing: the item is of no registered
 * kind, `owned` is false (foreign code or a foreign package), or its data fails the schema (said
 * once in the console per kind). The item is a frozen copy (D109 row 8, D115).
 */
export function gate(item: Item, owned: boolean): { view: SiteView; item: Item } | undefined {
  const found = siteViews.get(item.kind);
  if (!found || !owned || item.op === "clear") return undefined;
  const issues: { path: string; message: string }[] = [];
  try {
    if (!found.schema.check(item.data, "data", issues)) {
      if (!warned.has(item.kind)) {
        warned.add(item.kind);
        console.error(
          `defineItemView: an item of ${item.kind} does not fit its schema (${issues
            .slice(0, 3)
            .map((i) => `${i.path}: ${i.message}`)
            .join("; ")}): it is drawn the built-in way`,
        );
      }
      return undefined;
    }
    return { view: found.view, item: deepFreeze(structuredClone(item)) };
  } catch {
    // A schema that throws refuses the item, and so does data too deep for the browser to copy.
    return undefined;
  }
}

/**
 * What the site's view reads of `ctx`, read through at each access: a built-in view's context
 * without the package index and `foreign` (D124, D152).
 */
export function siteCtx(ctx: ItemCtx): SiteItemCtx {
  return {
    get language() {
      return ctx.language;
    },
    translator: () => ctx.translator(),
    get linker() {
      return ctx.linker;
    },
    get output() {
      return ctx.output;
    },
    get act() {
      return ctx.act;
    },
    feature: (name) => ctx.feature(name),
  };
}

/** The site's view of `first`, mounted; nothing when the item is not the site's to draw. */
export async function mountSiteView(
  env: ItemEnv,
  body: HTMLElement,
  first: Item,
  ctx: ItemCtx,
): Promise<ItemView | undefined> {
  const owner = env.siteOwner();
  const kind = first.kind;
  if (!owner && siteViews.has(kind) && !kept.has(kind)) {
    kept.add(kind);
    console.warn(
      `defineItemView: the site's view of ${kind} does not draw an item that may come from outside the site: what foreign code made, and items or a snapshot that the page gives an element without saying that they are the site's (its property \`provenance\`, docs/model.md)`,
    );
  }
  const site = owner && gate(first, true);
  if (!site) return undefined;
  const { view, item } = site;
  const name = `pg-site-${++counter}`;
  const light = h("div", { slot: name, "data-pg-item": item.kind });
  const narrow = siteCtx(ctx);
  owner.append(light);
  body.replaceChildren(h("slot", { name }));
  let made: ItemView;
  try {
    made = view(light, item, narrow);
  } catch (error) {
    console.error(`the item view of ${item.kind} threw while it was made:`, error);
    light.remove();
    body.replaceChildren();
    return (await FRAME_VIEW.load())(body, item, ctx);
  }
  let gone = false;
  return {
    update(next) {
      if (gone) return;
      // The item is checked again, and one that no longer fits is not shown to the view.
      const seen = gate(next, !!env.siteOwner())?.item;
      if (!seen) return;
      try {
        made.update(seen);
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
