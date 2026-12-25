// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `@paidia/vue` (docs/plan.md D89, D127): the elements as Vue components
 * (`Playground`, `PlaygroundOutput`, `PlaygroundControl`, `PlaygroundTabs`), typed props, events
 * and named slots, the composables, and `itemView` and `controlView` (a Vue component as the view
 * of an item kind or a control, docs/plan.md D124). The components are printed from the elements'
 * API (`packages/adapters/gen`); they are plain `defineComponent`s, so no
 * `isCustomElement` setting is needed. Vue 3.5.
 *
 *   <Playground language="python" v-model="code" @items="log" />
 *
 * `@paidia/vue/types` types the bare elements in a template instead.
 */
export * from "./generated/components.ts";
export { defineElements } from "./generated/host.ts";
export {
  type ElementSource,
  type Selectable,
  useElementPlayground,
  usePlaygroundState,
} from "./hooks.ts";
export {
  type ControlViewProps,
  controlView,
  type ItemViewProps,
  itemView,
  type PropOf,
} from "./views.ts";
export type {
  PlaygroundModel,
  PlaygroundSnapshot,
  SiteItem,
  SiteItemViewHandle,
} from "@paidia/core/element";
