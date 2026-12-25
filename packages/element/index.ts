/**
 * The element classes without defining them (docs/plan.md D69): a page that
 * wants its own tag names, or to extend one, imports these; `define.js`
 * registers them under the standard names. Also `configure({ base })`,
 * `diagnoseSandbox()`, and `addStyleSheet()` and `setDefaultStyles()`, which
 * style every playground (docs/styling.md), and the elements' interfaces as types
 * (`PaidiaPlaygroundElement`, `PaidiaPlaygroundAttributes`, `PlaygroundModel`, …).
 */
export { configure, diagnoseSandbox } from "../kernel/index.ts";
export type {
  ConfigureOptions,
  Consent,
  Defaults,
  EditorExtensionsSource,
  FeatureDeclarations,
  FrameDocument,
  FrameKind,
  FramesOption,
  Placement,
  RemoteConfig,
  SandboxOptions,
  SiteFeatureOptions,
  SiteFeatureWhen,
  Source,
  VariantOption,
} from "../kernel/index.ts";
export { addStyleSheet, setDefaultStyles } from "../core/styles.ts";
export { defineItemView } from "../view/define-item-view.ts";
export type { Linker } from "../view/linker.ts";
export type {
  ItemViewSpec,
  SiteItem,
  SiteItemCtx,
  SiteItemViewHandle,
} from "../view/define-item-view.ts";
// What a framework package's control view receives (`controlView`, D124).
export type { BoundControl, ControlViewContext } from "../core/controls/index.ts";
export {
  type ElementClass,
  PaidiaControl,
  PaidiaOutput,
  PaidiaPlayground,
  PaidiaTabs,
} from "./shells.ts";
// Every generated interface: the elements', their attributes, properties and events, and the
// model's types they name; the framework packages import them from here (D148).
export type * from "./generated/elements.ts";
// The types those name in turn, so that a framework package's declarations name them from here.
export type { AskDetail, Diagnostic, PlaygroundState } from "../core/index.ts";
export type { Catalogue } from "../data/messages.ts";
export type { L10nFile } from "../protocol/l10n.ts";
export type { CodeRange, ItemsDetail } from "../data/snapshot.ts";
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
