/**
 * Highlighting from a package's TextMate grammar (docs/plan.md D9), with
 * Shiki's JavaScript regex engine: no WebAssembly, no eval, so it runs on a
 * page under a strict policy, before anything is activated.
 *
 * Colours are classes, never inline styles: Shiki's CSS-variables theme maps
 * scopes to a dozen roles (`var(--pg-token-keyword)`), and each role becomes
 * a class (`pg-t-keyword`), themed by the page's custom properties. One
 * table, three uses: the editor (line by line, `tokenizeLine`), static HTML
 * (`toHtml`) and code items.
 */
import {
  type CodeToTokensBaseOptions,
  createCssVariablesTheme,
  createHighlighterCoreSync,
  type HighlighterCore,
} from "@shikijs/core";
import { createJavaScriptRegexEngine } from "@shikijs/engine-javascript";

type GrammarState = NonNullable<CodeToTokensBaseOptions["grammarState"]>;

/** A grammar as a package ships it: TextMate JSON with a name and a scopeName. */
export interface Grammar {
  name: string;
  scopeName: string;
  [key: string]: unknown;
}

/** The classes a token can have: one role, and font styles. */
export const ROLES = [
  "keyword",
  "string",
  "string-expression",
  "comment",
  "constant",
  "parameter",
  "function",
  "punctuation",
  "link",
  "inserted",
  "deleted",
  "changed",
] as const;
export type Role = (typeof ROLES)[number];

export interface Token {
  /** Offsets within the line (or the code, for `tokenize`). */
  from: number;
  to: number;
  /** Space-separated classes; empty for plain text. */
  classes: string;
}

const THEME = "pg";
const PREFIX = "--pg-";
const ROLE_OF = /^var\(--pg-token-([a-z-]+)\)$/;

/** Shiki's FontStyle bits. */
const ITALIC = 1;
const BOLD = 2;
const UNDERLINE = 4;

function classesOf(color: string | undefined, fontStyle: number | undefined): string {
  const out: string[] = [];
  const role = color ? ROLE_OF.exec(color)?.[1] : undefined;
  if (role) out.push(`pg-t-${role}`);
  if (fontStyle && fontStyle > 0) {
    if (fontStyle & ITALIC) out.push("pg-t-italic");
    if (fontStyle & BOLD) out.push("pg-t-bold");
    if (fontStyle & UNDERLINE) out.push("pg-t-underline");
  }
  return out.join(" ");
}

export class Highlighter {
  readonly #shiki: HighlighterCore;
  readonly #names = new Map<string, string>();

  /**
   * `strict` refuses a grammar with a rule the JavaScript engine cannot
   * translate (the conformance kit); pages are forgiving and skip such rules.
   */
  constructor(grammars: readonly Grammar[], options: { strict?: boolean } = {}) {
    this.#shiki = createHighlighterCoreSync({
      engine: createJavaScriptRegexEngine({ forgiving: !options.strict }),
      themes: [createCssVariablesTheme({ name: THEME, variablePrefix: PREFIX, fontStyle: true })],
      langs: grammars.map((g) => ({ ...g })) as never,
    });
    for (const g of grammars) {
      this.#names.set(g.name, g.name);
      this.#names.set(g.scopeName, g.name);
    }
  }

  /** The grammar's name for a name or a scope name, or undefined if it is not loaded. */
  language(nameOrScope: string): string | undefined {
    return this.#names.get(nameOrScope);
  }

  /**
   * One line's tokens, from the state after the previous line (none for the
   * first), and the state after this one. Lines never contain "\n".
   */
  tokenizeLine(
    language: string,
    line: string,
    state: GrammarState | undefined,
  ): { tokens: Token[]; state: GrammarState | undefined } {
    const lines = this.#shiki.codeToTokensBase(line, {
      lang: language,
      theme: THEME,
      ...(state ? { grammarState: state } : {}),
    });
    const tokens: Token[] = [];
    for (const t of lines[0] ?? []) {
      const classes = classesOf(t.color, t.fontStyle);
      tokens.push({ from: t.offset, to: t.offset + t.content.length, classes });
    }
    return { tokens, state: this.#shiki.getLastGrammarState(lines) };
  }

  /** Every token of `code`, with offsets into it. */
  tokenize(language: string, code: string): Token[] {
    const out: Token[] = [];
    let state: GrammarState | undefined;
    let offset = 0;
    for (const line of code.split("\n")) {
      const result = this.tokenizeLine(language, line, state);
      for (const t of result.tokens)
        out.push({ from: offset + t.from, to: offset + t.to, classes: t.classes });
      state = result.state;
      offset += line.length + 1;
    }
    return out;
  }

  /** `code` as HTML: spans with classes, text escaped, no style attributes. */
  toHtml(language: string, code: string): string {
    let html = "";
    let at = 0;
    for (const t of this.tokenize(language, code)) {
      if (t.from > at) html += escapeHtml(code.slice(at, t.from));
      const text = escapeHtml(code.slice(t.from, t.to));
      html += t.classes ? `<span class="${t.classes}">${text}</span>` : text;
      at = t.to;
    }
    return html + escapeHtml(code.slice(at));
  }
}

const made = new WeakMap<Grammar, Highlighter>();

/**
 * The highlighter of a package the catalogue loaded (`kernel/grammar.ts` checks and parses
 * its grammar), made on first use and kept with the grammar.
 */
export function highlighterOf(entry: { grammarData: Grammar }): Highlighter {
  let highlighter = made.get(entry.grammarData);
  if (!highlighter) {
    highlighter = new Highlighter([entry.grammarData]);
    made.set(entry.grammarData, highlighter);
  }
  return highlighter;
}

export function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
