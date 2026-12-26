// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The `Highlighter` of `@paidia/core/highlight` (docs/plan.md D112, D121), for a build or a
 * bundler, declared whole: its options, and what it does. It is `highlight.ts`'s, and translates a
 * grammar's patterns when it is given neither compiled patterns nor a `translate` function. So the
 * translator is a static import of this file: what a page loads imports only its types.
 */
import {
  type Grammar,
  type GrammarState,
  type HighlighterOptions,
  Highlighter as PageHighlighter,
  type Token,
} from "./highlight.ts";
import { translate } from "./highlight-translate.ts";

/** Colours code by TextMate grammars: `new Highlighter([grammar])`. */
export const Highlighter: new (
  grammars: readonly Grammar[],
  options?: HighlighterOptions,
) => Highlighter = class extends PageHighlighter {
  constructor(grammars: readonly Grammar[], options: HighlighterOptions = {}) {
    super(grammars, options.compiled || options.translate ? options : { ...options, translate });
  }
};

export interface Highlighter {
  /** The grammar's name for a name or a scope name, or undefined if it is not loaded. */
  language(nameOrScope: string): string | undefined;
  /**
   * One line's tokens, from the state after the previous line (none for the first), and the state
   * after this one. Lines never contain "\n". `literals`: where the line's text is a character's, a
   * number's, a symbol's or a string's mark, so that a bracket there is none.
   * A name that no loaded grammar has throws, here and below, but for those of plain text (`text`,
   * `plaintext`, `txt`, `plain`, and no name, ""), which gets no colours.
   */
  tokenizeLine(
    language: string,
    line: string,
    state: GrammarState | undefined,
  ): {
    tokens: Token[];
    literals: { from: number; to: number }[];
    state: GrammarState | undefined;
  };
  /** Every token of `code`, with offsets into it. */
  tokenize(language: string, code: string): Token[];
  /** `code` as a text node for plain text and a `<span class>` for each coloured token, made in `doc` (the page's). */
  spans(language: string, code: string, doc?: Document): DocumentFragment;
  /** `code` as HTML: spans with classes, text escaped, no style attributes. */
  toHtml(language: string, code: string): string;
}
