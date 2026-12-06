/**
 * The highlighter's tokens against the reference it replaced (docs/plan.md D112): Shiki's
 * full `@shikijs/core` highlighter with the JavaScript engine, which `core/highlight.ts` used
 * until it moved to `@shikijs/primitive`. The same grammar and the same text must give the
 * same tokens. A test holds it for this repository's grammars; for another repository's,
 *
 *   node packages/conformance/token-equality.ts <grammar.json>…
 *
 * reads each grammar and as sample text every source-looking file under its directory (two
 * levels, 200 kB), and exits 1 when one differs. The compiled form (D121) is held to the same:
 * it is made and checked with `build/grammar-compile.ts`, and the script says whether the
 * grammar compiles, how many bytes (brotli) it takes as source and compiled, and if it
 * does not compile, why.
 */
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { brotliCompressSync } from "node:zlib";
import {
  type CodeToTokensBaseOptions,
  createCssVariablesTheme,
  createHighlighterCoreSync,
} from "@shikijs/core";
import { createJavaScriptRegexEngine } from "@shikijs/engine-javascript";
import { compileGrammar, sampleText, serialiseCompiled } from "../build/grammar-compile.ts";
import { type Grammar, Highlighter, type Token } from "../core/highlight.ts";
import { translate } from "../core/highlight-translate.ts";

export { sampleText };

type State = NonNullable<CodeToTokensBaseOptions["grammarState"]>;

const ROLE_OF = /^var\(--pg-token-([a-z-]+)\)$/;

/** The tokens `core/highlight.ts` gave before D112, computed with `@shikijs/core`. */
export function referenceTokens(grammar: Grammar, code: string): Token[] {
  const shiki = createHighlighterCoreSync({
    engine: createJavaScriptRegexEngine({ forgiving: true }),
    themes: [createCssVariablesTheme({ name: "pg", variablePrefix: "--pg-", fontStyle: true })],
    langs: [{ ...grammar }] as never,
  });
  const out: Token[] = [];
  let state: State | undefined;
  let offset = 0;
  for (const line of code.split("\n")) {
    const lines = shiki.codeToTokensBase(line, {
      lang: grammar.name,
      theme: "pg",
      tokenizeTimeLimit: 0,
      ...(state ? { grammarState: state } : {}),
    });
    for (const t of lines[0] ?? []) {
      const classes: string[] = [];
      const role = t.color ? ROLE_OF.exec(t.color)?.[1] : undefined;
      if (role) classes.push(`pg-t-${role}`);
      const style = t.fontStyle ?? 0;
      if (style & 1) classes.push("pg-t-italic");
      if (style & 2) classes.push("pg-t-bold");
      if (style & 4) classes.push("pg-t-underline");
      out.push({
        from: offset + t.offset,
        to: offset + t.offset + t.content.length,
        classes: classes.join(" "),
      });
    }
    state = shiki.getLastGrammarState(lines);
    offset += line.length + 1;
  }
  shiki.dispose();
  return out;
}

/** The first index where two token lists differ, or -1 when equal. */
export function firstDifference(a: readonly Token[], b: readonly Token[]): number {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i];
    const y = b[i];
    if (!x || !y || x.from !== y.from || x.to !== y.to || x.classes !== y.classes) return i;
  }
  return -1;
}

/** Compares one grammar on `code`: the index of the first differing token (-1: equal). */
export function compare(grammar: Grammar, code: string): number {
  return firstDifference(
    referenceTokens(grammar, code),
    new Highlighter([grammar], { translate, tokenizeTimeLimit: 0 }).tokenize(grammar.name, code),
  );
}

if (import.meta.main) {
  let failed = false;
  for (const file of process.argv.slice(2)) {
    const grammar = JSON.parse(readFileSync(file, "utf8")) as Grammar;
    const sample = sampleText(dirname(file)) || readFileSync(file, "utf8");
    const at = compare(grammar, sample);
    const text = readFileSync(file, "utf8");
    const compiled = compileGrammar(text, [sample]);
    const brotli = (t: string) => brotliCompressSync(t).length;
    console.log(
      `${grammar.name.padEnd(18)} ${String(sample.length).padStart(7)} chars  ${at < 0 ? "equal" : `DIFFERENT at token ${at}`}  ${compiled.ok ? `compiles (${compiled.patterns} patterns; brotli ${brotli(text)} B as source, ${brotli(serialiseCompiled(compiled.form))} B compiled)` : `does not compile: ${compiled.reason}`}`,
    );
    if (at >= 0) failed = true;
  }
  process.exit(failed ? 1 : 0);
}
