// SPDX-License-Identifier: MIT OR Apache-2.0
"use client";
/**
 * `@paidia/react` (docs/plan.md D87, D127, D124): the elements as React
 * components (`Playground`, `PlaygroundOutput`, `PlaygroundControl`, `PlaygroundTabs`), typed props,
 * events and slots (`runIcon`, `toolbarSlot`, …), the hooks, `itemView` and `controlView` (a React
 * component as the view of an item kind or a control), and the JSX types of the bare elements. The components
 * are printed from the elements' API (`packages/adapters/gen`).
 *
 *   <Playground language="python" value={code} onChange={setCode} />
 *
 * React 19 or later; the file is a client module, so a server component imports
 * it and passes `<StaticCode>` (`@paidia/react/server`) as children.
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
