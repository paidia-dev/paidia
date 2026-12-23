// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The regex engine of the highlighter (docs/plan.md D112, D121): Shiki's scanner over the
 * expressions a grammar's patterns become. A pattern is looked up in the compiled ones
 * first (`CompiledGrammar`, built at build time) and translated only if `translate` is
 * given, so a page whose grammars are all compiled holds no translator. A pattern that is
 * neither compiled nor translatable is skipped, or throws when `forgiving` is off.
 *
 * Only Shiki's `/raw` entry is imported: the package's index names the translator too, and a
 * site's bundler that splits by file (esbuild) would load it with this module (D135).
 */
import { createJavaScriptRawEngine } from "@shikijs/engine-javascript/raw";
import { compiledExpressionsSchema } from "../protocol/compiled-grammar.ts";
import { formatIssues, map } from "../protocol/schema.ts";

/** A grammar pattern as a JavaScript regular expression; throws for one it cannot translate. */
export type Translate = (pattern: string) => RegExp;

/**
 * A grammar under the name Shiki finds it by. TextMate's `name` is optional: without one it is the
 * scope name, which every grammar has.
 */
export const named = <G extends { name?: string; scopeName: string }>(
  grammar: G,
): G & { name: string } => ({ ...grammar, name: grammar.name || grammar.scopeName });

export interface GrammarEngineOptions {
  compiled?: ((pattern: string) => RegExp | undefined) | undefined;
  translate?: Translate | undefined;
  forgiving: boolean;
  /** Called with each pattern the engine is asked for (the kit's completeness check). */
  onPattern?: ((pattern: string) => void) | undefined;
}

/** Matches nowhere: a pattern that is skipped. */
const NOTHING = /(?!)/;

export function createGrammarEngine(
  options: GrammarEngineOptions,
): ReturnType<typeof createJavaScriptRawEngine> {
  const { compiled, translate, forgiving, onPattern } = options;
  const { createScanner, createString } = createJavaScriptRawEngine();
  const cache = new Map<string, RegExp>();
  const build = (pattern: string): RegExp => {
    onPattern?.(pattern);
    try {
      const found = compiled?.(pattern) ?? translate?.(pattern);
      if (found) return found;
      throw new Error(`no compiled form and no translator for ${pattern}`);
    } catch (error) {
      if (forgiving) return NOTHING;
      throw error;
    }
  };
  const expression = (pattern: string): RegExp => {
    const found = cache.get(pattern) ?? build(pattern);
    cache.set(pattern, found);
    return found;
  };
  return {
    createScanner: (patterns) =>
      createScanner(patterns.map((p) => (typeof p === "string" ? expression(p) : p))),
    createString,
  };
}

const escapeText = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

/**
 * A template stands for the patterns the tokenizer makes from an `end` or `while` pattern
 * by writing the begin match's text over each `\N` (each character that means something to
 * a pattern escaped with a backslash): the string asked for is matched against the
 * pattern's segments, the captured texts are read from it, and written into the expression's
 * parts with the characters that mean something to a JavaScript pattern escaped.
 */
const compiledExpressions = map(compiledExpressionsSchema, ({ patterns, templates }) => {
  const built = new Map(
    Object.entries(patterns).map(([pattern, { source, flags }]) => [
      pattern,
      new RegExp(source, flags),
    ]),
  );
  const made = templates.map(({ segments, parts, flags }) => ({
    find: new RegExp(`^${segments.map(escapeText).join("(.*?)")}$`, "s"),
    parts,
    flags,
  }));
  return (pattern: string): RegExp | undefined => {
    const found = built.get(pattern);
    if (found) return found;
    for (const { find, parts, flags } of made) {
      const match = find.exec(pattern);
      if (!match) continue;
      const captured = match.slice(1).map((text) => escapeText(text.replace(/\\([\s\S])/g, "$1")));
      return new RegExp(parts.map((part, i) => part + (captured[i] ?? "")).join(""), flags);
    }
    return undefined;
  };
});

/**
 * The expressions of a compiled form (`CompiledGrammar`, D121), by the strings the
 * tokenizer asks for. Throws for what does not fit the protocol's schema and for a pattern
 * that does not build: the caller then translates the grammar's patterns instead.
 */
export function readCompiled(form: unknown): (pattern: string) => RegExp | undefined {
  const read = compiledExpressions.read(form);
  if (!read.ok)
    throw new Error(`it is not a compiled grammar: ${formatIssues(read.issues.slice(0, 1))}`);
  return read.value;
}
