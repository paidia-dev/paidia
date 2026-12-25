// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `@paidia/core/highlight` (docs/plan.md D112, D121), for a build or a bundler: `highlight()`, the
 * ranges, and the `Highlighter` that colours code at build time. A page loads `highlight.ts`
 * instead, whose chunks hold no translator. Here `new Highlighter(grammars)` translates a
 * grammar's patterns itself (`core/highlighter.ts`), so the translator is a static import of this
 * entry, which a page never loads.
 */
export { highlight, highlightRanges } from "./highlight.ts";
export {
  escapeHtml,
  type Grammar,
  type GrammarState,
  type HighlighterOptions,
  type Token,
  type Translate,
} from "../core/highlight.ts";
export { Highlighter } from "../core/highlighter.ts";
