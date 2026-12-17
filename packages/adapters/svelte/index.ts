// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `@paidia/svelte` (docs/plan.md D89, D127): the four elements as Svelte 5
 * components (`Playground`, `PlaygroundOutput`, `PlaygroundItems`, `PlaygroundControl`), shipped as
 * source (the site's build compiles them), their props, the elements' types, `defineElements`,
 * the helpers that read the model's snapshot, and `itemView` and `controlView` (a Svelte component as the view of an
 * item kind or a control, docs/plan.md D124). The components are printed from the elements' API
 * (`packages/adapters/gen`).
 *
 *   <Playground language="python" bind:value onitems={(d) => log(d)} />
 *
 * `@paidia/svelte/types` types the bare elements instead.
 */
export { default as Playground } from "./generated/Playground.svelte";
export { default as PlaygroundControl } from "./generated/PlaygroundControl.svelte";
export { default as PlaygroundItems } from "./generated/PlaygroundItems.svelte";
export { default as PlaygroundOutput } from "./generated/PlaygroundOutput.svelte";
export type {
  PaidiaControlElement,
  PaidiaControlEventMap,
  PaidiaItemsElement,
  PaidiaItemsEventMap,
  PaidiaOutputElement,
  PaidiaOutputEventMap,
  PaidiaPlaygroundElement,
  PaidiaPlaygroundEventMap,
  PlaygroundControlProps,
  PlaygroundItemsProps,
  PlaygroundOutputProps,
  PlaygroundProps,
} from "./generated/props.ts";
export { defineElements } from "./host.ts";
export { elementPlayground, playgroundState, type Selectable } from "./state.ts";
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
