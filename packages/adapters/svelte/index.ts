// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `paidia/svelte` (docs/plan.md D89, D127): the four elements as Svelte 5
 * components (`Playground`, `PlaygroundOutput`, `PlaygroundItems`, `PlaygroundControl`), shipped as
 * source (the site's build compiles them), their props, and the helpers that
 * read the model's snapshot. The components are printed from the elements' API
 * (`packages/adapters/gen`).
 *
 *   <Playground language="python" bind:value onitems={(d) => log(d)} />
 *
 * `paidia/types/svelte` types the bare elements instead.
 */
export { default as Playground } from "./generated/Playground.svelte";
export { default as PlaygroundControl } from "./generated/PlaygroundControl.svelte";
export { default as PlaygroundItems } from "./generated/PlaygroundItems.svelte";
export { default as PlaygroundOutput } from "./generated/PlaygroundOutput.svelte";
export type {
  PlaygroundControlProps,
  PlaygroundItemsProps,
  PlaygroundOutputProps,
  PlaygroundProps,
} from "./generated/props.ts";
export { elementPlayground, playgroundState } from "./state.ts";
export type { PlaygroundModel, PlaygroundSnapshot } from "../../element/generated/elements.ts";
