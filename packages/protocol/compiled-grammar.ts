// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A grammar's compiled form (docs/plan.md D121): the grammar itself with the JavaScript
 * regular expressions a page would get by translating each Oniguruma pattern of it, made
 * once at build time. A page fetches this file in place of the grammar file. Data, never
 * code: each pattern is its source and its flags, built in the page with
 * `new RegExp(source, flags)` (`readCompiled`, `core/grammar-engine.ts`, which checks the
 * same shape as this schema without loading the schema code). The patterns are keyed by the
 * exact string the tokenizer hands the regex engine (a rule's pattern with its `\A` and `\G`
 * anchors resolved; `build/grammar-compile.ts` lists them), so the page needs no translator.
 * An `end` or `while` pattern that refers to the begin match is a template: the tokenizer
 * substitutes the captured text at run time, and so does the page, into the expression's
 * parts.
 */
import { array, type Infer, literal, number, object, record, string, unknown } from "./schema.ts";

/** The flags a compiled pattern may have; the build asks for `d` (indices) and `g`, `v` or `u`. */
const COMPILED_FLAGS = "dgimsuvy";

const expression = {
  source: string({ maxLength: 100_000 }),
  flags: string({ minLength: 1, maxLength: COMPILED_FLAGS.length, pattern: /^[dgimsuvy]+$/ }),
};

export const compiledGrammarSchema = object({
  compiled: literal(1),
  /** sha256 of the grammar file, hex: the form was made from that grammar and no other. */
  grammar: string({ pattern: /^[0-9a-f]{64}$/ }),
  /** The grammar file's JSON, unchanged: what the tokenizer reads. */
  definition: record(unknown()),
  patterns: record(object(expression)),
  /**
   * The patterns whose text the tokenizer fills in at run time (`\1` in an `end` or `while`
   * pattern). `segments` is the pattern's text around its references (one more than `refs`),
   * `refs` the capture each reference names, `parts` the expression's source around them.
   */
  templates: array(
    object({
      segments: array(string({ maxLength: 100_000 })),
      refs: array(number({ integer: true, minimum: 0, maximum: 99 })),
      parts: array(string({ maxLength: 100_000 })),
      flags: expression.flags,
    }),
  ),
});
export type CompiledGrammar = Infer<typeof compiledGrammarSchema>;
