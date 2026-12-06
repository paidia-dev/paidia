// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `paidia/solid` (docs/plan.md D127): the four elements as Solid 2 components (`Playground`,
 * `PlaygroundOutput`, `PlaygroundItems`, `PlaygroundControl`), typed props, events and slots, and
 * the primitives over the model. The components are printed from the elements' API
 * (`packages/adapters/gen`); they are written with `Dynamic`, so no Solid compiler plugin is
 * needed for them.
 *
 *   <Playground language="python" value={code()} onChange={setCode} />
 *
 * `paidia/types/solid` types the bare elements in JSX instead.
 */
export * from "./generated/components.ts";
export { createElementPlayground, createPlaygroundState } from "./state.ts";
export type { PlaygroundModel, PlaygroundSnapshot } from "../../element/generated/elements.ts";
