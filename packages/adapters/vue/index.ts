// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `paidia/vue` (docs/plan.md D89, D127): the four elements as Vue components
 * (`Playground`, `PlaygroundOutput`, `PlaygroundItems`, `PlaygroundControl`), typed props, events
 * and named slots, and the composables. The components are printed from the elements'
 * API (`packages/adapters/gen`); they are plain `defineComponent`s, so no
 * `isCustomElement` setting is needed. Vue 3.5.
 *
 *   <Playground language="python" v-model="code" @items="log" />
 *
 * `paidia/types/vue` types the bare elements in a template instead.
 */
export * from "./generated/components.ts";
export { useElementPlayground, usePlaygroundState } from "./hooks.ts";
export type { PlaygroundModel, PlaygroundSnapshot } from "../../element/generated/elements.ts";
