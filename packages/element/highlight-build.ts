// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `@paidia/core/highlight` (docs/plan.md D112, D121), for a build or a bundler: `highlight()`, the
 * ranges, and the `Highlighter` that colours code at build time. A page loads `highlight.ts`
 * instead, whose chunks hold no translator. Here `new Highlighter(grammars)` translates a
 * grammar's patterns when it is given neither compiled patterns nor a `translate` function,
 * so the translator is a static import of this entry, which a page never loads.
 */
import { Highlighter as PageHighlighter } from "../core/highlight.ts";
import { translate } from "../core/highlight-translate.ts";

export { highlight, highlightRanges } from "./highlight.ts";
export { escapeHtml, type Grammar, highlighterOf, type Token } from "../core/highlight.ts";

export class Highlighter extends PageHighlighter {
  constructor(...[grammars, options = {}]: ConstructorParameters<typeof PageHighlighter>) {
    super(grammars, options.compiled || options.translate ? options : { ...options, translate });
  }
}
