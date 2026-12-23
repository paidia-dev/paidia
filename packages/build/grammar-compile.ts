// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A grammar's compiled form (docs/plan.md D121), made at build time: every pattern of the
 * grammar translated to a JavaScript regular expression, written as data
 * (`CompiledGrammar`, `packages/protocol/compiled-grammar.ts`). `assemble` calls it. It is
 * kept only where it is the same grammar to the page: the tokens of the package's examples
 * and sample files equal the translated grammar's, and every pattern the tokenizer asks for
 * is in the form. Anything else returns the reason, and the package ships its grammar alone.
 *
 * Imports Shiki, which the builder of D77 has no `node_modules` for: `assemble` loads this
 * file only when it can, and notes when it cannot.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createCssVariablesTheme } from "@shikijs/core";
import { defaultJavaScriptRegexConstructor } from "@shikijs/engine-javascript";
import {
  codeToTokensBase,
  createShikiPrimitive,
  getLastGrammarState,
  type ShikiPrimitive,
} from "@shikijs/primitive";
import { createGrammarEngine, named, readCompiled } from "../core/grammar-engine.ts";
import { type CompiledGrammar, compiledGrammarSchema } from "../protocol/compiled-grammar.ts";
import { formatIssues, validate } from "../protocol/schema.ts";

/** What a grammar's rule can hand the regex engine: its pattern fields. */
const PATTERN_FIELDS = ["match", "begin", "end", "while"] as const;

/** The pattern fields of a grammar's rules, with the name of the field. */
export function grammarPatterns(grammar: unknown): { field: string; pattern: string }[] {
  const out: { field: string; pattern: string }[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) for (const n of node) walk(n);
    else if (node && typeof node === "object") {
      for (const [key, value] of Object.entries(node)) {
        if (typeof value === "string" && (PATTERN_FIELDS as readonly string[]).includes(key))
          out.push({ field: key, pattern: value });
        else walk(value);
      }
    }
  };
  walk(grammar);
  return out;
}

/** A reference to the begin match in an `end` or `while` pattern, as the tokenizer reads it. */
const BACK_REFERENCE = /\\(\d+)/g;

/** Stands for the i-th reference while a template is translated: a private-use character, kept as it is. */
const placeholder = (i: number) => String.fromCharCode(0xe000 + i);

/**
 * The strings the tokenizer gives the regex engine for one pattern: `\z` rewritten, and
 * `\A` and `\G` kept or blanked (`￿`, which matches nothing) by whether the rule
 * may match at the line's start and at the search start. The same transformation as the
 * tokenizer's own.
 */
export function patternVariants(pattern: string): string[] {
  // `\z` first, scanning escape pairs, as the tokenizer does when it reads the rule.
  let source = "";
  let hasAnchor = false;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern.charAt(i);
    if (ch === "\\" && i + 1 < pattern.length) {
      const next = pattern.charAt(i + 1);
      if (next === "z") source += "$(?!\\n)(?<!\\n)";
      else {
        if (next === "A" || next === "G") hasAnchor = true;
        source += ch + next;
      }
      i++;
    } else source += ch;
  }
  if (!hasAnchor) return [source];
  const variants = new Set<string>();
  for (const allowA of [false, true])
    for (const allowG of [false, true]) {
      let out = "";
      for (let i = 0; i < source.length; i++) {
        const ch = source.charAt(i);
        if (ch === "\\" && i + 1 < source.length) {
          const next = source.charAt(i + 1);
          const blank = "\\￿";
          if (next === "A") out += allowA ? "\\A" : blank;
          else if (next === "G") out += allowG ? "\\G" : blank;
          else out += ch + next;
          i++;
        } else out += ch;
      }
      variants.add(out);
    }
  return [...variants];
}

export type CompileResult =
  | { ok: true; form: CompiledGrammar; patterns: number }
  | { ok: false; reason: string };

/** The ECMAScript level the form is built for: the `v` flag, Chrome 112, Firefox 116, Safari 17. */
const TARGET = "ES2024";

const THEME = createCssVariablesTheme({ name: "pg", variablePrefix: "--pg-", fontStyle: true });

type State = NonNullable<ReturnType<typeof getLastGrammarState>>;

/** Every token of `code`, as the highlighter reads them: line by line, with the state between. */
function tokens(prim: ShikiPrimitive, name: string, code: string): string[] {
  const out: string[] = [];
  let state: State | undefined;
  let offset = 0;
  for (const line of code.split("\n")) {
    const lines = codeToTokensBase(prim, line, {
      lang: name,
      theme: "pg",
      // No time limit: a slow line would be cut early on one side and not the other, and the
      // comparison would depend on the machine's load.
      tokenizeTimeLimit: 0,
      ...(state ? { grammarState: state } : {}),
    });
    for (const t of lines[0] ?? [])
      out.push(`${offset + t.offset}:${t.content.length}:${t.color}:${t.fontStyle}`);
    state = getLastGrammarState(prim, lines);
    offset += line.length + 1;
  }
  return out;
}

const primitive = (grammar: object, engine: ReturnType<typeof createGrammarEngine>) =>
  createShikiPrimitive({ engine, themes: [THEME], langs: [{ ...grammar }] as never });

/** The compiled form of a grammar file's text, checked against `samples` (the texts to colour). */
export function compileGrammar(grammarText: string, samples: readonly string[]): CompileResult {
  const grammar = named(JSON.parse(grammarText) as { name?: string; scopeName: string });
  if (typeof grammar.name !== "string")
    return { ok: false, reason: "the grammar has no scopeName" };
  const patterns: CompiledGrammar["patterns"] = {};
  const templates: CompiledGrammar["templates"] = [];
  const translate = (variant: string, pattern: string): RegExp | string => {
    let regexp: RegExp & { rawOptions?: object };
    try {
      regexp = defaultJavaScriptRegexConstructor(variant, {
        target: TARGET,
        lazyCompileLength: Number.POSITIVE_INFINITY,
      });
    } catch (error) {
      return `the pattern ${JSON.stringify(pattern)} does not translate (${error instanceof Error ? error.message : String(error)})`;
    }
    // Options beyond the source and flags (a search clipped at `\G`, hidden or transferred
    // captures) belong to the translator's own RegExp subclass, which is not data.
    return Object.keys(regexp.rawOptions ?? {}).length > 0
      ? `the pattern ${JSON.stringify(pattern)} needs the translator's own RegExp (${Object.keys(regexp.rawOptions ?? {}).join(", ")}: a \\G inside an alternative, say), which is not data`
      : regexp;
  };
  for (const { field, pattern } of grammarPatterns(grammar)) {
    const references = (field === "end" || field === "while") && /\\(\d+)/.test(pattern);
    for (const variant of patternVariants(pattern)) {
      if (references) {
        // The tokenizer writes the begin match's text over each reference at run time: the
        // form keeps the translation with the places the text goes.
        const segments = variant.split(BACK_REFERENCE).filter((_, i) => i % 2 === 0);
        const refs = [...variant.matchAll(BACK_REFERENCE)].map((m) => Number(m[1]));
        let k = 0;
        const result = translate(
          variant.replace(BACK_REFERENCE, () => placeholder(k++)),
          pattern,
        );
        if (typeof result === "string") return { ok: false, reason: result };
        const parts: string[] = [""];
        for (const ch of result.source) {
          if (parts.length <= refs.length && ch === placeholder(parts.length - 1)) parts.push("");
          else parts[parts.length - 1] += ch;
        }
        if (parts.length !== refs.length + 1 || /[\ue000-\ue0ff]/.test(parts.join("")))
          return {
            ok: false,
            reason: `the ${field} pattern ${JSON.stringify(pattern)} does not keep its references once each, in order, when translated`,
          };
        if (!templates.some((t) => t.segments.join("\0") === segments.join("\0")))
          templates.push({ segments, refs, parts, flags: result.flags });
        continue;
      }
      if (patterns[variant]) continue;
      const result = translate(variant, pattern);
      if (typeof result === "string") return { ok: false, reason: result };
      patterns[variant] = { source: result.source, flags: result.flags };
    }
  }
  const form: CompiledGrammar = {
    compiled: 1,
    grammar: createHash("sha256").update(grammarText).digest("hex"),
    definition: grammar,
    patterns,
    templates,
  };
  // The form as the page reads it, not as it was made.
  const reason = verifyCompiled(grammarText, serialiseCompiled(form), samples);
  return reason === undefined
    ? { ok: true, form, patterns: Object.keys(patterns).length + templates.length }
    : { ok: false, reason };
}

/**
 * Why a compiled form (its file's text) is not the same grammar to the page as the
 * grammar file's text, or undefined: it belongs to that file, holds its grammar, builds, holds every pattern
 * the tokenizer asks for, and gives the translated grammar's tokens on `samples`.
 */
export function verifyCompiled(
  grammarText: string,
  formText: string,
  samples: readonly string[],
): string | undefined {
  const grammar = named(JSON.parse(grammarText) as { name?: string; scopeName: string });
  let compiled: (pattern: string) => RegExp | undefined;
  let definition: { name: string };
  try {
    const json = JSON.parse(formText) as { grammar?: unknown; definition?: unknown };
    if (json.grammar !== createHash("sha256").update(grammarText).digest("hex"))
      return "it was made for another grammar file";
    const valid = validate(compiledGrammarSchema, json);
    if (!valid.ok) return `the form is not valid: ${formatIssues(valid.issues)}`;
    if (!isDeepStrictEqual(json.definition, grammar))
      return "its grammar is not the grammar file's";
    definition = json.definition as { name: string };
    compiled = readCompiled(json);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  const asked = new Set<string>();
  const translated = primitive(
    grammar,
    createGrammarEngine({
      translate: (p) => defaultJavaScriptRegexConstructor(p, { target: "auto" }),
      forgiving: true,
      onPattern: (p) => asked.add(p),
    }),
  );
  const fromForm = primitive(definition, createGrammarEngine({ compiled, forgiving: false }));
  try {
    for (const sample of samples) {
      const a = tokens(translated, grammar.name, sample);
      const b = tokens(fromForm, grammar.name, sample);
      const at = a.findIndex((t, i) => t !== b[i]);
      if (at >= 0 || a.length !== b.length)
        return `its tokens differ from the translated grammar's at token ${at < 0 ? Math.min(a.length, b.length) : at}`;
    }
  } catch (error) {
    return `the form does not hold the patterns of its grammar (${error instanceof Error ? error.message : String(error)})`;
  } finally {
    translated.dispose();
    fromForm.dispose();
  }
  const missing = [...asked].find((p) => compiled(p) === undefined);
  return missing === undefined
    ? undefined
    : `the form lacks the pattern ${JSON.stringify(missing)}`;
}

/** The file's text: JSON, with U+FFFF (the blanked anchor) written as an escape. */
export function serialiseCompiled(form: CompiledGrammar): string {
  return `${JSON.stringify(form).replaceAll("\uffff", "\\uffff")}\n`;
}

/** Source-looking text under `dir`: two levels, no `node_modules`, at most `limit` characters. */
export function sampleText(dir: string, limit = 200_000): string {
  let sample = "";
  let full = false;
  const walk = (d: string, depth: number) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      if (full || sample.length >= limit) return;
      const path = join(d, entry.name);
      if (entry.isDirectory()) {
        if (depth < 2 && entry.name !== "node_modules") walk(path, depth + 1);
      } else if (
        entry.isFile() &&
        !/\.(json|wasm|png|lock|nix|svg|ico|woff2?|gz|br)$|\.part\d+$/.test(entry.name)
      ) {
        try {
          sample += `${readFileSync(path, "utf8")}\n`;
          // The limit holds: cut at the last line end within it.
          if (sample.length > limit) {
            const end = sample.lastIndexOf("\n", limit);
            sample = sample.slice(0, end > 0 ? end + 1 : limit);
            full = true;
          }
        } catch {
          // unreadable: not source
        }
      }
    }
  };
  walk(dir, 0);
  return sample;
}

/** The texts a package's grammar is checked on: each example, the sample files, the grammar itself. */
export function samplesOf(dir: string, examples: readonly string[], grammarText: string): string[] {
  const own = examples.map((path) => readFileSync(join(dir, path), "utf8"));
  return [...own, sampleText(dir), grammarText];
}
