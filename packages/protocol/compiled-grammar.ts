// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A grammar's compiled form (docs/plan.md D121): the JavaScript regular expressions a
 * page would get by translating each Oniguruma pattern of the grammar, made once at build
 * time. Data, never code: each pattern is its source and its flags, built in the page with
 * `new RegExp(source, flags)` (`readCompiled`, `core/grammar-engine.ts`, which checks the same shape
 * as this schema without loading the schema code). The patterns are keyed by the exact string the tokenizer
 * hands the regex engine (a rule's pattern with its `\A` and `\G` anchors resolved;
 * `build/grammar-compile.ts` lists them), so the page needs no translator.
 */
import { type Infer, literal, object, record, string } from "./schema.ts";

/** The flags a compiled pattern may have; the build asks for `d` (indices) and `g`, `v` or `u`. */
const COMPILED_FLAGS = "dgimsuvy";

export const compiledGrammarSchema = object({
  compiled: literal(1),
  /** sha256 of the grammar file, hex: the form belongs to that grammar and no other. */
  grammar: string({ pattern: /^[0-9a-f]{64}$/ }),
  patterns: record(
    object({
      source: string({ maxLength: 100_000 }),
      flags: string({ minLength: 1, maxLength: COMPILED_FLAGS.length, pattern: /^[dgimsuvy]+$/ }),
    }),
  ),
});
export type CompiledGrammar = Infer<typeof compiledGrammarSchema>;
