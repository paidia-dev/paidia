/**
 * Registers the elements as small shells (docs/plan.md D69). Each loads
 * its implementation when its `load` attribute says, by default when it comes
 * near the viewport (D110); the editor loads when one is first needed.
 *
 *   <script type="module" src="/paidia/element/define.js"></script>
 *
 * Also exports `configure()`, `addStyleSheet()` and `setDefaultStyles()`, so a
 * page without a bundler has them from the file it already loads, and the
 * elements' interfaces as types (`PaidiaPlaygroundElement`, …):
 *
 *   import { addStyleSheet } from "/paidia/element/define.js";
 *
 * The style registry is global (docs/plan.md D76), so a bundled copy of the
 * library on the same page shares it.
 */
export { configure } from "../kernel/index.ts";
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
export type { L10nFile } from "../protocol/l10n.ts";
export { addStyleSheet, setDefaultStyles } from "../core/styles.ts";
export type {
  PaidiaControlElement,
  PaidiaControlEventMap,
  PaidiaOutputElement,
  PaidiaOutputEventMap,
  PaidiaPlaygroundElement,
  PaidiaPlaygroundEventMap,
  PaidiaTabsElement,
} from "./generated/elements.ts";
import { defineOnce } from "./shell.ts";
import { PaidiaControl, PaidiaOutput, PaidiaPlayground, PaidiaTabs } from "./shells.ts";

defineOnce("paidia-playground", PaidiaPlayground);
defineOnce("paidia-output", PaidiaOutput);
defineOnce("paidia-control", PaidiaControl);
defineOnce("paidia-tabs", PaidiaTabs);

// `data-upgrade` on the one script in <head> that loads this file, read as embed.js reads its
// data-* (D88): wrap the page's plain code blocks, and those a later change brings (D80, D128).
const UPGRADE = { load: () => import("./upgrade.ts").then((m) => m.upgrade) };
const tags =
  typeof document === "undefined"
    ? []
    : [...document.querySelectorAll("script")].filter((s) => s.src === import.meta.url);
const [tag] = tags;
if (tag && tags.length === 1 && tag.parentElement === document.head) {
  const selector = tag.getAttribute("data-upgrade");
  if (selector !== null)
    void UPGRADE.load().then((upgrade) => upgrade(selector.trim() || undefined, { observe: true }));
} else if (tags.some((s) => s.hasAttribute("data-upgrade")))
  console.error(
    `define.js: data-upgrade is read from exactly one script that loads ${import.meta.url}, in <head>`,
  );
