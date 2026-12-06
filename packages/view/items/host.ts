// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Hosts an item view (docs/plan.md D108, D126): gives it its context and loads its chunk, with
 * the first item of its kind, through the loader's hash guard. Text and ANSI are the base's
 * (`../item.ts`). A kind with no view of its own is drawn by its renderer in a frame.
 *
 * A part of the item that links to the document (a tree node, a diagnostic) speaks to the item's
 * linker, which tells the editor the part's ranges while one is hovered or focused, else the
 * item's source while the pointer or focus is on the item (`../item.ts` decides which).
 */
import type { Item, Range } from "../../protocol/index.ts";
import type { ItemEnv } from "../item.ts";
import type { Linker } from "../linker.ts";
import type { ItemCtx, ItemView, ItemViewFactory } from "./types.ts";

/** What the frame lends a view. */
export interface Frame {
  env: ItemEnv;
  current(): Item;
  /** The playground's own linker, if the items link to one. */
  outer(): Linker | undefined;
  /** The ranges of the part under the pointer or focus. */
  setPart(ranges: readonly Range[], scroll?: boolean): void;
}

function load(kind: string): Promise<{ default: ItemViewFactory }> {
  switch (kind) {
    case "application/vnd.playground.code+json":
      return import("./view-code.ts");
    case "application/vnd.playground.tree+json":
      return import("./view-tree.ts");
    case "application/vnd.playground.table+json":
      return import("./view-table.ts");
    case "application/vnd.playground.diagnostics+json":
      return import("./view-diagnostics.ts");
    case "application/vnd.playground.verdicts+json":
      return import("./view-verdicts.ts");
    case "application/vnd.playground.graph+json":
      return import("./view-graph.ts");
    case "image/svg+xml":
      return import("./view-svg.ts");
    default:
      return import("./view-frame.ts");
  }
}

export async function mountItemView(
  host: HTMLElement,
  item: Item,
  frame: Frame,
  /** The site's view for this kind, when the kernel let the item through to it (D124). */
  site?: unknown,
): Promise<ItemView> {
  const { env, outer } = frame;
  const linker: Linker = {
    show: (ranges, scroll) => frame.setPart(ranges, scroll),
    hovered: () => outer()?.hovered(),
    lineOffset: () => outer()?.lineOffset?.() ?? 0,
    linked: () => outer()?.linked?.() ?? [],
    marked: () => outer()?.marked?.() ?? [],
  };
  const ctx: ItemCtx = {
    get catalog() {
      return env.catalog();
    },
    get language() {
      return env.language();
    },
    get translator() {
      return env.translator();
    },
    get linker() {
      return outer() ? linker : undefined;
    },
    get act(): ItemCtx["act"] {
      return env.live(frame.current())
        ? (action: string, args?: unknown, event?: Event) =>
            env.act(frame.current(), action, args, event)
        : undefined;
    },
  };
  if (site !== undefined) {
    const owner = env.owner();
    if (owner) return (await import("./site.ts")).mountSiteView(owner, host, item, ctx, site);
  }
  const view = (await load(item.kind)).default;
  return view(host, item, ctx);
}
