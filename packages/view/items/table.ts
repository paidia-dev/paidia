// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The framework's item views as a table (docs/plan.md D126, D140): a row for each kind it draws
 * with a view of its own, and the chunk that holds the view. Text without tags and ANSI are the
 * base's (`../item.ts`). The table holds kinds and loads only, no view code.
 *
 * The site's views (`defineItemView`, D124) are a list of their own, behind `gate()` in
 * `site.ts`. `host.ts` tries these rows first, then the site's view, then `FRAME_VIEW`: a kind
 * the framework draws is never the site's, and nothing reaches the site's view that `gate()`
 * refuses.
 */
import type { Item, PartView } from "../../protocol/index.ts";
import type { ItemViewFactory } from "./types.ts";

export interface ItemViewRow {
  readonly kind: string;
  /** The row draws the items of a part with this `view` alone (D174, `VIEW_DRAWS` of the protocol). */
  readonly view?: PartView;
  /** Whether the row draws this item; without it, every item of the kind. */
  readonly when?: (item: Item) => boolean;
  readonly load: () => Promise<ItemViewFactory>;
}

export const ITEM_VIEWS: readonly ItemViewRow[] = [
  {
    kind: "application/vnd.playground.code+json",
    load: () => import("./view-code.ts").then((m) => m.default),
  },
  {
    kind: "application/vnd.playground.tree+json",
    load: () => import("./rare.ts").then((m) => m.tree),
  },
  {
    kind: "application/vnd.playground.table+json",
    load: () => import("./rare.ts").then((m) => m.table),
  },
  {
    kind: "application/vnd.playground.diagnostics+json",
    load: () => import("./view-diagnostics.ts").then((m) => m.default),
  },
  {
    kind: "application/vnd.playground.verdicts+json",
    load: () => import("./rare.ts").then((m) => m.verdicts),
  },
  {
    kind: "application/vnd.playground.graph+json",
    load: () => import("./view-graph.ts").then((m) => m.default),
  },
  {
    kind: "application/mathml+xml",
    load: () => import("./view-formula.ts").then((m) => m.default),
  },
  {
    kind: "application/vnd.playground.state+json",
    load: () => import("./view-state.ts").then((m) => m.default),
  },
  {
    kind: "application/vnd.playground.state+json",
    view: "cells",
    load: () => import("./view-cells.ts").then((m) => m.default),
  },
  {
    kind: "application/vnd.playground.trace+json",
    load: () => import("./view-trace.ts").then((m) => m.default),
  },
  { kind: "audio/wav", load: () => import("./view-sound.ts").then((m) => m.default) },
  {
    kind: "audio/wav",
    view: "wave",
    load: () => import("./view-wave.ts").then((m) => m.default),
  },
  { kind: "image/svg+xml", load: () => import("./view-svg.ts").then((m) => m.default) },
  { kind: "image/png", load: () => import("./view-image.ts").then((m) => m.default) },
  { kind: "image/jpeg", load: () => import("./view-image.ts").then((m) => m.default) },
  { kind: "image/webp", load: () => import("./view-image.ts").then((m) => m.default) },
  {
    kind: "application/vnd.playground.canvas+json",
    load: () => import("./view-canvas.ts").then((m) => m.default),
  },
  {
    kind: "application/vnd.playground.file+json",
    load: () => import("./view-file.ts").then((m) => m.default),
  },
  {
    kind: "application/vnd.playground.goals+json",
    load: () => import("./view-goals.ts").then((m) => m.default),
  },
  // Text with tags (D95): the base draws any other text.
  {
    kind: "text/plain",
    when: (item) => (item.tags?.length ?? 0) > 0,
    load: () => import("./view-tags.ts").then((m) => m.default),
  },
];

/** A kind with no view of its own (`text/html`, a package's own): its renderer, in a frame. */
export const FRAME_VIEW = { load: () => import("./view-frame.ts").then((m) => m.default) };

/**
 * The framework's row for `item` (among `rows`), if it draws it with a view of its own: that of the part's `view`,
 * and the usual one where the part has none, or one that does not draw this kind.
 */
export function builtInView(
  item: Item,
  view?: PartView,
  rows: readonly ItemViewRow[] = ITEM_VIEWS,
): ItemViewRow | undefined {
  const row = (of?: PartView) =>
    rows.find((r) => r.kind === item.kind && r.view === of && (r.when?.(item) ?? true));
  return (view && row(view)) ?? row();
}
