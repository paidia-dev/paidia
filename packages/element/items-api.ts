/**
 * Items without a DOM (docs/plan.md D69; `@paidia/core/items`): checking,
 * applying, choosing a part's (D174) and turning them into text, Markdown and standalone SVG, in
 * Node as in a browser. Nothing here starts an engine or draws.
 */
import { graphDataSvg } from "../core/graph.ts";
import { itemsToMarkdown } from "../data/markdown.ts";
import { toStorable, validateSnapshot } from "../data/snapshot.ts";
import {
  applyItems,
  checkItem,
  type Item,
  type KindData,
  itemsToText,
  partItems,
  validateItems,
} from "../protocol/index.ts";
import {
  array,
  boolean,
  literal,
  number,
  object,
  oneOf,
  optional,
  record,
  string,
  union,
  unknown,
} from "../protocol/schema.ts";

export {
  applyItems,
  checkItem,
  itemsToMarkdown,
  itemsToText,
  partItems,
  toStorable,
  validateItems,
  validateSnapshot,
};
/**
 * The schema builders (`schema.object({ text: schema.string() })`) for `defineItemView`'s
 * `schema` (D124); `Schema<T>`, `Optional<T>` (what `optional` returns) and `Infer` are their types.
 */
export const schema = {
  string,
  number,
  boolean,
  literal,
  oneOf,
  unknown,
  array,
  optional,
  object,
  record,
  union,
};
export type { Infer, Optional, Schema } from "../protocol/schema.ts";
export type { ItemsDetail, OutputSnapshot, RunInfo } from "../data/snapshot.ts";
export type { Item } from "../protocol/index.ts";

const GRAPH = "application/vnd.playground.graph+json";

/**
 * A graph item as a standalone SVG (in `currentColor`, no classes or custom
 * properties), for a file or an image; undefined for any other item, and for a graph that is too large
 * to be drawn: over 5000 nodes, edges and levels that the edges cross, all together.
 */
export async function graphSvg(item: Item): Promise<string | undefined> {
  if (item.kind !== GRAPH || item.op === "clear") return undefined;
  return graphDataSvg(item.data as KindData<typeof GRAPH>);
}
