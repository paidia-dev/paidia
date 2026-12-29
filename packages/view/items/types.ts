// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The contract of an item view (docs/plan.md D126): `view(host, item, ctx)` draws `item` into
 * `host`, an element whose inside the view owns, and returns what keeps it current. Every view
 * the framework draws is one; a site's own views take the same shape.
 */
import type { Translator } from "../../core/i18n.ts";
import type { FeatureApis } from "../../core/model/feature.ts";
import type { PackageIndex } from "../../kernel/index.ts";
import type { Item } from "../../protocol/index.ts";
import type { Entry } from "../dom.ts";
import type { Linker } from "../linker.ts";

/**
 * What a view the site wrote reads (D124): what a built-in view reads but the package index and
 * whether the item is foreign (a site's view never sees a foreign item): the words, the links,
 * the item's output and actions, and the frozen API of a feature (D152). Nothing of the kernel.
 * Read at each `update`, never kept.
 */
export interface SiteItemCtx {
  /** The id of the package that produced the item: its renderers draw its own kinds. */
  readonly language: string | undefined;
  /** The translator now (the language can change): read it at each draw, as a control's view does. */
  translator(): Translator;
  /** What the item's parts link to in the document; none where the items belong to no playground. */
  readonly linker: Linker | undefined;
  /**
   * The output the item belongs to, as a feature's API names it (`inspect(output, item, tag)`,
   * D95); none where the items belong to no output.
   */
  readonly output: string | undefined;
  /** Runs one of the item's actions; none while the item's buttons are off. */
  readonly act: ((action: string, args?: unknown, event?: Event) => void) | undefined;
  /**
   * The API of a feature the playground that produced the item installed (D152), the site's
   * included: only a frozen one, never loaded for the view. Nothing where the items belong to no
   * playground, for a feature not installed and for an API that is not frozen.
   */
  readonly feature: <K extends keyof FeatureApis>(name: K) => FeatureApis[K] | undefined;
}

/** What a view of the framework reads besides. */
export interface ItemCtx extends SiteItemCtx {
  readonly packages: PackageIndex;
  /**
   * Whether the item may come from foreign code or a foreign package (D115): it is drawn by the
   * framework's views and the built-in `text/html` renderer only, never a package's renderer.
   */
  readonly foreign: boolean;
  /** That output's title, in the package's words; none where there is none. */
  readonly title: string | undefined;
  /** The items the item is drawn among, itself included: what is counted over an output (D168). */
  readonly items: readonly Item[];
  /** Whether the output the item belongs to is of code that has been edited since (its marks are no longer true). */
  readonly stale: boolean;
  /** Whether the reader stopped the run the item is of: what still goes on in it ends. */
  readonly stopped: boolean;
  /**
   * The frame of an item that is drawn inside this one, a step's (D198): the same frame an output
   * gives its items, among `among`, linking through `linker`, with no buttons. `drawn` is called when
   * its view is drawn.
   */
  readonly entry: (
    first: Item,
    among: () => readonly Item[],
    linker: () => Linker | undefined,
    drawn: () => void,
  ) => Entry<Item>;
}

export interface ItemView {
  /** The item changed, or something in `ctx` did: set only what differs. */
  update(item: Item): void;
  destroy(): void;
}

/** A view whose first item needs a chunk more gives a promise (a long table, D194; a graph's layout). */
export type ItemViewFactory = (
  host: HTMLElement,
  item: Item,
  ctx: ItemCtx,
) => ItemView | Promise<ItemView>;
