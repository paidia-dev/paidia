// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `paidia/svelte` (docs/plan.md D89): the three elements as Svelte 5
 * components (`Playground`, `PlaygroundOutput`, `PlaygroundItems`), shipped as
 * source (the site's build compiles them), their props, and the helpers that
 * read the model's snapshot. The components are printed from the elements' API
 * (`packages/adapters/gen`).
 *
 *   <Playground language="python" bind:code onitems={(d) => log(d)} />
 *
 * `paidia/types/svelte` types the bare elements instead.
 */
export { default as Playground } from "./generated/Playground.svelte";
export { default as PlaygroundItems } from "./generated/PlaygroundItems.svelte";
export { default as PlaygroundOutput } from "./generated/PlaygroundOutput.svelte";
export type {
  PlaygroundItemsProps,
  PlaygroundOutputProps,
  PlaygroundProps,
} from "./generated/props.ts";
export { elementPlayground, playgroundState, playgroundStore } from "./state.ts";
