// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A grammar's compiled form (docs/plan.md D121): the grammar itself with the JavaScript
 * regular expressions a page would get by translating each Oniguruma pattern of it, made
 * once at build time. A page fetches this file in place of the grammar file. Data, never
 * code: each pattern is its source and its flags, built in the page with
 * `new RegExp(source, flags)` (`readCompiled`, `core/grammar-engine.ts`). The patterns are keyed by the
 * exact string the tokenizer hands the regex engine (a rule's pattern with its `\A` and `\G`
 * anchors resolved; `build/grammar-compile.ts` lists them), so the page needs no translator.
 * An `end` or `while` pattern that refers to the begin match is a template: the tokenizer
 * substitutes the captured text at run time, and so does the page, into the expression's
 * parts.
 */
import {
  array,
  type Infer,
  literal,
  number,
  object,
  record,
  refine,
  string,
  unknown,
} from "./schema.ts";

/** The flags a compiled pattern may have; the build asks for `d` (indices) and `g`, `v` or `u`. */
const COMPILED_FLAGS = "dgimsuvy";

const source = string({ maxLength: 100_000 });

/** A flag list the tokenizer can use: it reads indices and sets `lastIndex`. */
const flags = refine(
  string({ minLength: 1, maxLength: COMPILED_FLAGS.length, pattern: /^[dgimsuvy]+$/ }),
  (list) =>
    new Set(list).size === list.length && list.includes("d") && /[gy]/.test(list)
      ? undefined
      : `needs each flag once, with d, and g or y: ${list}`,
);

const expressions = {
  patterns: record(object({ source, flags })),
  /**
   * The patterns whose text the tokenizer fills in at run time (`\1` in an `end` or `while`
   * pattern). `segments` is the pattern's text around its references (one more than `refs`),
   * `refs` the capture each reference names, `parts` the expression's source around them.
   */
  templates: array(
    refine(
      object({
        segments: array(source),
        refs: array(number({ integer: true, minimum: 0, maximum: 99 })),
        parts: array(source),
        flags,
      }),
      ({ segments, refs, parts }) =>
        segments.length === refs.length + 1 && parts.length === segments.length
          ? undefined
          : "needs one segment and one part more than it has references",
    ),
  ),
};

/** What a page builds the expressions from; it reads the rest of the form before (`kernel/grammar.ts`). */
export const compiledExpressionsSchema = object({ compiled: literal(1), ...expressions });

export const compiledGrammarSchema = object({
  compiled: literal(1),
  /** sha256 of the grammar file, hex: the form was made from that grammar and no other. */
  grammar: string({ pattern: /^[0-9a-f]{64}$/ }),
  /** The grammar file's JSON, unchanged: what the tokenizer reads. */
  definition: record(unknown()),
  ...expressions,
});
export type CompiledGrammar = Infer<typeof compiledGrammarSchema>;
