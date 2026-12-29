// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Hosts an item view (docs/plan.md D108, D126, D140): gives it its context and loads its chunk,
 * with the first item of its kind, through the loader's hash guard. Which view draws a kind is the
 * table's (`table.ts`): the framework's row, that of a part's `view` (D174) before the usual one,
 * else the site's view through its gate, else the renderer in a frame. Text without tags and ANSI are the base's (`../item.ts`).
 *
 * A part of the item that links to the document (a tree node, a diagnostic) speaks to the item's
 * linker, which tells the editor the part's ranges while one is hovered or focused, else the
 * item's source while the pointer or focus is on the item (`../item.ts` decides which).
 */
import type { Item, Range } from "../../protocol/index.ts";
import { createItemEntry, frozenFeature, type ItemEnv } from "../item.ts";
import type { Linker } from "../linker.ts";
import { builtInView, FRAME_VIEW } from "./table.ts";
import type { ItemCtx, ItemView } from "./types.ts";

/** What the frame lends a view. */
export interface Frame {
  env: ItemEnv;
  current(): Item;
  /** The playground's own linker, if the items link to one. */
  outer(): Linker | undefined;
  /** The ranges of the part under the pointer or focus. */
  setPart(ranges: readonly Range[], scroll?: boolean): void;
}

/** The site's views (D124): a chunk of their own, loaded only on a page that registered one. */
const SITE = { load: () => import("./site.ts").then((m) => m.mountSiteView) };

export async function mountItemView(
  host: HTMLElement,
  item: Item,
  frame: Frame,
  /** The site registered views: ask them for a kind the framework does not draw (D124). */
  site?: boolean,
): Promise<ItemView> {
  const { env, outer } = frame;
  const linker: Linker = {
    show: (ranges, scroll) => frame.setPart(ranges, scroll),
    hovered: () => outer()?.hovered(),
    pointed: () => outer()?.pointed?.(),
    lineOffset: () => outer()?.lineOffset?.() ?? 0,
    numbered: () => outer()?.numbered?.() ?? outer()?.lineOffset?.() ?? 0,
    linked: () => outer()?.linked?.() ?? [],
    marked: () => outer()?.marked?.() ?? [],
    bands: () => outer()?.bands?.() ?? [],
  };
  const ctx: ItemCtx = {
    get packages() {
      return env.packages();
    },
    get language() {
      return env.language();
    },
    get foreign() {
      return env.foreign();
    },
    translator: () => env.translator(),
    get linker() {
      return outer() ? linker : undefined;
    },
    get output() {
      return env.output();
    },
    get title() {
      return env.title();
    },
    get items() {
      return env.items();
    },
    get stale() {
      return env.stale?.() === true;
    },
    get stopped() {
      return env.stopped?.() === true;
    },
    entry: (first, among, nested, drawn) =>
      createItemEntry(
        {
          ...env,
          items: among,
          linker: nested,
          // A step's items have no buttons: nothing of them is an output's to act on.
          live: () => false,
          viewDrawn: () => {
            env.viewDrawn?.();
            drawn();
          },
        },
        first,
      ),
    feature: ((name: string) => {
      const pg = env.playground();
      return pg ? frozenFeature(pg, name) : undefined;
    }) as ItemCtx["feature"],
    get act(): ItemCtx["act"] {
      return env.live(frame.current())
        ? (action: string, args?: unknown, event?: Event) =>
            env.act(frame.current(), action, args, event)
        : undefined;
    },
  };
  // The framework's views, then the site's (through its gate), then the renderer in a frame.
  const row = builtInView(item, env.view);
  if (row) return (await row.load())(host, item, ctx);
  if (site) {
    const mounted = await (await SITE.load())(env, host, item, ctx);
    if (mounted) return mounted;
  }
  return (await FRAME_VIEW.load())(host, item, ctx);
}
