// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `@paidia/preact` (docs/plan.md D87, D127): the elements as Preact
 * components (`Playground`, `PlaygroundOutput`, `PlaygroundControl`, `PlaygroundTabs`), typed props
 * and events, the hooks, `itemView` and `controlView` (a Preact component as the view of an item
 * kind or a control, docs/plan.md D124), and the JSX types of the bare elements. The components
 * are printed from the elements' API (`packages/adapters/gen`). Preact 11.
 *
 *   <Playground language="python" value={code} onChange={setCode} />
 *
 * `@paidia/preact/signals` has the same slices as signals.
 */
import "./generated/jsx.ts";

export * from "./generated/components.ts";
export { defineElements } from "./generated/host.ts";
export { type Selectable, useElementPlayground, usePlaygroundState } from "./hooks.ts";
export {
  type ControlViewProps,
  controlView,
  type ItemViewProps,
  itemView,
} from "./views.ts";
export type {
  PlaygroundModel,
  PlaygroundSnapshot,
  SiteItem,
  SiteItemViewHandle,
} from "@paidia/core/element";
