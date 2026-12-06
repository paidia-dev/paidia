/**
 * Registers the four elements as small shells (docs/plan.md D69). Each loads
 * its implementation when its `load` attribute says, by default when it comes
 * near the viewport (D110); the editor loads when one is first needed.
 *
 *   <script type="module" src="/paidia/element/define.js"></script>
 *
 * Also exports `configure()`, `addStyleSheet()` and `setDefaultStyles()`, so a
 * page without a bundler has them from the file it already loads:
 *
 *   import { addStyleSheet } from "/paidia/element/define.js";
 *
 * The style registry is global (docs/plan.md D76), so a bundled copy of the
 * library on the same page shares it.
 */
export { configure } from "../kernel/index.ts";
export { defineItemView } from "../view/define-item-view.ts";
export { addStyleSheet, setDefaultStyles } from "../core/styles.ts";
import { defineOnce } from "./shell.ts";
import { PaidiaControl, PaidiaItems, PaidiaOutput, PaidiaPlayground } from "./shells.ts";

defineOnce("paidia-playground", PaidiaPlayground);
defineOnce("paidia-output", PaidiaOutput);
defineOnce("paidia-items", PaidiaItems);
defineOnce("paidia-control", PaidiaControl);

// `data-upgrade` on the script that loads this file: wrap the page's plain code blocks (D80).
for (const script of document.querySelectorAll<HTMLScriptElement>("script[data-upgrade]"))
  if (script.src === import.meta.url)
    void import("./upgrade.ts").then((m) =>
      m.upgrade(script.getAttribute("data-upgrade")?.trim() || undefined),
    );
