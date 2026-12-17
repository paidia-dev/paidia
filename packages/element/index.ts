/**
 * The element classes without defining them (docs/plan.md D69): a page that
 * wants its own tag names, or to extend one, imports these; `define.js`
 * registers them under the standard names. Also `configure({ base })`,
 * `diagnoseSandbox()`, and `addStyleSheet()` and `setDefaultStyles()`, which
 * style every playground (docs/styling.md), and the elements' interfaces as types
 * (`PaidiaPlaygroundElement`, …).
 */
export { configure, diagnoseSandbox } from "../kernel/index.ts";
export { addStyleSheet, setDefaultStyles } from "../core/styles.ts";
export { defineItemView } from "../view/define-item-view.ts";
export type {
  ItemViewSpec,
  SiteItem,
  SiteItemCtx,
  SiteItemViewHandle,
} from "../view/define-item-view.ts";
export { PaidiaControl, PaidiaItems, PaidiaOutput, PaidiaPlayground } from "./shells.ts";
export type {
  PaidiaControlElement,
  PaidiaControlEventMap,
  PaidiaItemsElement,
  PaidiaItemsEventMap,
  PaidiaOutputElement,
  PaidiaOutputEventMap,
  PaidiaPlaygroundElement,
  PaidiaPlaygroundEventMap,
} from "./generated/elements.ts";
export type { UpgradeOptions } from "./upgrade.ts";

/** `upgrade.ts`, a chunk of its own. */
const UPGRADE = { load: () => import("./upgrade.ts").then((m) => m.upgrade) };

/**
 * Wraps plain `<pre><code class="language-x">` blocks in playgrounds
 * (docs/plan.md D80); see `upgrade.ts`. Loaded when called.
 */
export function upgrade(
  selector?: string,
  options?: import("./upgrade.ts").UpgradeOptions,
): Promise<HTMLElement[]> {
  return UPGRADE.load().then((upgrade) => upgrade(selector, options));
}
