/**
 * Code highlighted as the editor highlights it, for a static block (docs/plan.md
 * D65): HTML whose spans carry the `pg-t-*` classes, which `playground.css`
 * colours inside an element of class `pg-code` (or `pg`). Loads the package's
 * manifest and grammar only, never an engine (D5). This is the entry a page loads
 * (`highlight.js`); `@paidia/core/highlight`, for a build or a bundler, is `highlight-build.ts`.
 */
import { highlighterOf, type Token } from "../core/highlight.ts";
import { packageIndex } from "../kernel/index.ts";

export async function highlight(
  language: string,
  code: string,
  options: { base?: string } = {},
): Promise<string> {
  const l = await packageIndex(options.base).language(language);
  return (await highlighterOf(l)).toHtml(l.grammar, code);
}

/**
 * The same highlighting as ranges (D66): `{ from, to, classes }` with offsets
 * into `code` and the `pg-t-*` classes, for a page whose own editor marks the
 * text. Plain text has no range.
 */
export async function highlightRanges(
  language: string,
  code: string,
  options: { base?: string } = {},
): Promise<Token[]> {
  const l = await packageIndex(options.base).language(language);
  return (await highlighterOf(l))
    .tokenize(l.grammar, code)
    .filter((t) => t.classes !== "" && t.to > t.from);
}

export { escapeHtml, type Grammar, highlighterOf, type Token } from "../core/highlight.ts";
