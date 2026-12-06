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
  compiled?: ((pattern: string) => RegExp | undefined) | undefined;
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
    const found = compiled?.(pattern);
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

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === "string");

/** A flag list the tokenizer can use: each flag once, with `d` (indices) and `g` or `y` (`lastIndex`). */
const usable = (flags: string) =>
  /^[dgimsuvy]+$/.test(flags) &&
  new Set(flags).size === flags.length &&
  flags.includes("d") &&
  /[gy]/.test(flags);

const escapeText = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

/**
 * The expressions of a compiled form (`CompiledGrammar`, D121), by the strings the
 * tokenizer asks for. Throws unless the form has the closed shape of the protocol's schema:
 * for each pattern a source and flags from `dgimsuvy`, each once, with `d` (the tokenizer
 * reads indices) and `g` or `y` (it sets `lastIndex`); or if a pattern does not build. The
 * caller then translates the grammar's patterns instead. Written out here, not read by the
 * schema, so the highlighter's chunk holds no schema code.
 *
 * A template stands for the patterns the tokenizer makes from an `end` or `while` pattern
 * by writing the begin match's text over each `\N` (each character that means something to
 * a pattern escaped with a backslash): the string asked for is matched against the
 * pattern's segments, the captured texts are read from it, and written into the expression's
 * parts with the characters that mean something to a JavaScript pattern escaped.
 */
export function readCompiled(form: unknown): (pattern: string) => RegExp | undefined {
  if (!isObject(form) || form["compiled"] !== 1) throw new Error("it is not a compiled grammar");
  const patterns = form["patterns"];
  const templates = form["templates"];
  if (!isObject(patterns) || !Array.isArray(templates)) throw new Error("it has no patterns");
  const out = new Map<string, RegExp>();
  for (const [pattern, entry] of Object.entries(patterns)) {
    if (
      !isObject(entry) ||
      typeof entry["source"] !== "string" ||
      typeof entry["flags"] !== "string"
    )
      throw new Error("a pattern is not a source and flags");
    const { source, flags } = entry as { source: string; flags: string };
    if (source.length > 100_000 || !usable(flags))
      throw new Error(`a pattern has an unusable flag list: ${flags}`);
    out.set(pattern, new RegExp(source, flags));
  }
  const made = templates.map((t: unknown) => {
    if (!isObject(t) || !isStrings(t["segments"]) || !isStrings(t["parts"]))
      throw new Error("a template is not segments and parts");
    const { segments, parts, refs, flags } = t as {
      segments: string[];
      parts: string[];
      refs: unknown;
      flags: unknown;
    };
    if (
      !Array.isArray(refs) ||
      !refs.every((n) => Number.isInteger(n) && n >= 0) ||
      segments.length !== refs.length + 1 ||
      parts.length !== segments.length ||
      typeof flags !== "string" ||
      !usable(flags)
    )
      throw new Error("a template does not fit its references");
    const find = new RegExp(`^${segments.map(escapeText).join("(.*?)")}$`, "s");
    return { find, parts, flags, count: refs.length };
  });
  return (pattern) => {
    const found = out.get(pattern);
    if (found) return found;
    for (const t of made) {
      const match = t.find.exec(pattern);
      if (!match) continue;
      let source = t.parts[0] as string;
      for (let i = 1; i <= t.count; i++)
        source += escapeText((match[i] as string).replace(/\\([\s\S])/g, "$1")) + t.parts[i];
      return new RegExp(source, t.flags);
    }
    return undefined;
  };
}
