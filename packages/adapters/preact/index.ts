// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `paidia/preact` (docs/plan.md D87, D127): the four elements as Preact
 * components (`Playground`, `PlaygroundOutput`, `PlaygroundItems`, `PlaygroundControl`), typed props
 * and events, the hooks, and the JSX types of the bare elements. The components
 * are printed from the elements' API (`packages/adapters/gen`). Preact 11.
 *
 *   <Playground language="python" value={code} onChange={setCode} />
 *
 * `paidia/preact/signals` has the same slices as signals.
 */
import "./generated/jsx.ts";

export * from "./generated/components.ts";
export { useElementPlayground, usePlaygroundState } from "./hooks.ts";
export type { PlaygroundModel, PlaygroundSnapshot } from "../../element/generated/elements.ts";
