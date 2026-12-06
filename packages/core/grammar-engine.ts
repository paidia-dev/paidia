// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The regex engine of the highlighter (docs/plan.md D112, D121): Shiki's scanner over the
 * expressions a grammar's patterns become. A pattern is looked up in the compiled ones
 * first (`CompiledGrammar`, built at build time) and translated only if `translate` is
 * given, so a page whose grammars are all compiled holds no translator. A pattern that is
 * neither compiled nor translatable is skipped, or throws when `forgiving` is off.
 */
import { JavaScriptScanner } from "@shikijs/engine-javascript";
import { createJavaScriptRawEngine } from "@shikijs/engine-javascript/raw";

/** A grammar pattern as a JavaScript regular expression; throws for one it cannot translate. */
export type Translate = (pattern: string) => RegExp;

export interface GrammarEngineOptions {
  compiled?: ReadonlyMap<string, RegExp> | undefined;
  translate?: Translate | undefined;
  forgiving: boolean;
  /** Called with each pattern the engine is asked for (the kit's completeness check). */
  onPattern?: ((pattern: string) => void) | undefined;
}

export function createGrammarEngine(
  options: GrammarEngineOptions,
): ReturnType<typeof createJavaScriptRawEngine> {
  const { compiled, translate, forgiving, onPattern } = options;
  const cache = new Map<string, RegExp | Error>();
  const regexConstructor = (pattern: string): RegExp => {
    onPattern?.(pattern);
    const found = compiled?.get(pattern);
    if (found) return found;
    if (!translate) throw new Error(`no compiled form and no translator for ${pattern}`);
    return translate(pattern);
  };
  return {
    createScanner: (patterns) =>
      new JavaScriptScanner(patterns, { forgiving, cache, regexConstructor }),
    createString: createJavaScriptRawEngine().createString,
  };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The patterns of a compiled form (`CompiledGrammar`, D121) as regular expressions, by the
 * strings the tokenizer asks for. Throws unless the form has the closed shape of the
 * protocol's schema: `compiled: 1`, the sha256 of its grammar, and for each pattern a
 * source and flags from `dgimsuvy`, each once, with `d` (the tokenizer reads indices) and
 * `g` or `y` (it sets `lastIndex`); or if a pattern does not build. The caller then
 * translates the grammar instead. Written out here, not read by the schema, so the
 * highlighter's chunk holds no schema code.
 */
export function readCompiled(form: unknown): Map<string, RegExp> {
  if (!isObject(form) || form["compiled"] !== 1) throw new Error("it is not a compiled grammar");
  if (typeof form["grammar"] !== "string" || !/^[0-9a-f]{64}$/.test(form["grammar"]))
    throw new Error("it names no grammar file");
  const patterns = form["patterns"];
  if (!isObject(patterns)) throw new Error("it has no patterns");
  const out = new Map<string, RegExp>();
  for (const [pattern, entry] of Object.entries(patterns)) {
    if (
      !isObject(entry) ||
      typeof entry["source"] !== "string" ||
      typeof entry["flags"] !== "string"
    )
      throw new Error("a pattern is not a source and flags");
    const { source, flags } = entry as { source: string; flags: string };
    if (
      source.length > 100_000 ||
      !/^[dgimsuvy]+$/.test(flags) ||
      new Set(flags).size !== flags.length ||
      !flags.includes("d") ||
      !/[gy]/.test(flags)
    )
      throw new Error(`a pattern has an unusable flag list: ${flags}`);
    out.set(pattern, new RegExp(source, flags));
  }
  return out;
}
