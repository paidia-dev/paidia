// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `@paidia/solid` (docs/plan.md D127): the elements as Solid 2 components (`Playground`,
 * `PlaygroundOutput`, `PlaygroundControl`, `PlaygroundTabs`), typed props, events and slots, and
 * the primitives over the model, and `itemView` and `controlView` (a Solid component as the view of
 * an item kind or a control, docs/plan.md D124). The components are printed from the elements' API
 * (`packages/adapters/gen`); they are written with `Dynamic`, so no Solid compiler plugin is
 * needed for them.
 *
 *   const [code, setCode] = createSignal('print("hi")');
 *   const [playground, ref] = createElementPlayground();
 *   const running = createPlaygroundState(playground, (s) => s.state.running.length > 0);
 *
 *   <Playground ref={ref} language="python" value={code()} onInput={setCode} />
 *
 * `@paidia/solid/types` types the bare elements in JSX instead.
 */
export * from "./generated/components.ts";
export { defineElements } from "./generated/host.ts";
export { createElementPlayground, createPlaygroundState, type Selectable } from "./state.ts";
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
