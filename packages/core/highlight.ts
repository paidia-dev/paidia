/**
 * Highlighting from a package's TextMate grammar (docs/plan.md D9), with
 * Shiki's tokenizer primitives (`@shikijs/primitive`: no HTML printer, no `hast`) and its
 * JavaScript regex engine: no WebAssembly, no eval, so it runs on a page under a strict
 * policy, before anything is activated. It is `@paidia/core/highlight` (D112), off the static
 * path: `upgrade()` and the static view never load it.
 *
 * Colours are classes, never inline styles: Shiki's CSS-variables theme maps
 * scopes to a dozen roles (`var(--pg-token-keyword)`), and each role becomes
 * a class (`pg-t-keyword`), themed by the page's custom properties. One
 * table, three uses: the editor (line by line, `tokenizeLine`), static HTML
 * (`toHtml`) and code items.
 */
import { createCssVariablesTheme } from "@shikijs/core";
import { createShikiPrimitive, isPlainLang, type ShikiPrimitive } from "@shikijs/primitive";
import type { Grammar, GrammarSource } from "../kernel/index.ts";
import { turnsHtml } from "../data/turns.ts";
import { codeText } from "./code-text.ts";
import { escapeHtml } from "./escape.ts";
import { createGrammarEngine, named, readCompiled, type Translate } from "./grammar-engine.ts";

export type { Grammar, Translate };

/** What the tokenizer carries from one line to the next. */
export type GrammarState = ReturnType<
  ReturnType<ShikiPrimitive["getLanguage"]>["tokenizeLine2"]
>["ruleStack"];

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

/**
 * The scopes in which a bracket or a word is a character or a name and opens nothing (D236): `'('`, `#\(`, `$(`, `?(`. The theme
 * has no colour for most of them. The tokenizer marks them as it does for VS Code's pairs of brackets.
 */
const LITERALS = [
  "constant.character - constant.character.format.placeholder",
  "constant.char",
  "constant.numeric",
  // A string that is a shell's command has a command's colour, and its marks are the string's still.
  "punctuation.definition.string - string",
  // The OCaml grammar that Shiki and VS Code have.
  "markup.punctuation.quote",
  // A symbol is a name, whatever it is called: `:do` begins no block. By TextMate's own names for one.
  // The marks around symbols are none: `%i[` opens a list of them.
  "constant.other.symbol - meta.embedded - punctuation",
  "constant.language.symbol - meta.embedded - punctuation",
];

/** What `tokenizeLine2` says of a token, in one number: a bit for its brackets, its style, its colour's place. */
const HAS_BRACKETS = 1 << 10;
const fontStyleOf = (metadata: number): number => (metadata >>> 11) & 15;
const colourOf = (metadata: number): number => (metadata >>> 15) & 511;

/** Shiki's FontStyle bits. */
const ITALIC = 1;
const BOLD = 2;
const UNDERLINE = 4;

function classesOf(role: string | undefined, fontStyle: number): string {
  const out: string[] = [];
  if (role) out.push(`pg-t-${role}`);
  if (fontStyle & ITALIC) out.push("pg-t-italic");
  if (fontStyle & BOLD) out.push("pg-t-bold");
  if (fontStyle & UNDERLINE) out.push("pg-t-underline");
  return out.join(" ");
}

/** Whether a grammar has rules at all (a foreign package's has none: nothing to translate). */
const hasPatterns = (g: Grammar): boolean =>
  Boolean(g["repository"]) || (Array.isArray(g["patterns"]) && g["patterns"].length > 0);

/** What a `Highlighter` is made with, beside its grammars. */
export interface HighlighterOptions {
  /** Refuses a grammar with a rule that cannot become an expression; such a rule is left out otherwise. */
  strict?: boolean;
  /** The patterns' expressions, made at build time. */
  compiled?: ((pattern: string) => RegExp | undefined) | undefined;
  /** Makes an expression of a pattern. */
  translate?: Translate | undefined;
  /** Is told each pattern that is asked for. */
  onPattern?: ((pattern: string) => void) | undefined;
  /**
   * Stops a line's tokenizing after this many ms, its rest in one colour; 0 never. Unset, it is
   * Shiki's 500 on a page, for the reader's thread, and 0 where there is no document: what a
   * build or a server writes must not depend on how busy the machine is (D121).
   */
  tokenizeTimeLimit?: number | undefined;
}

export class Highlighter {
  readonly #shiki: ShikiPrimitive;
  readonly #names = new Map<string, string>();
  /** The role of each colour of the theme, by its place there. */
  readonly #roles: readonly (string | undefined)[];
  readonly #timeLimit: number | undefined;

  /**
   * A pattern becomes an expression from `compiled` (the grammars' compiled forms, built
   * at build time) or by `translate`; a grammar with patterns needs one of the two
   * (the package index's entry carries it, `highlighterOf`; `loadTranslator()` gives the
   * translator). `strict` refuses a grammar with a rule that cannot become an expression
   * (the conformance kit); pages are forgiving and skip such rules (D121).
   */
  constructor(grammars: readonly Grammar[], options: HighlighterOptions = {}) {
    if (!options.compiled && !options.translate && grammars.some(hasPatterns))
      throw new Error("a highlighter needs `compiled` patterns or a `translate` function (D121)");
    this.#timeLimit =
      options.tokenizeTimeLimit ?? (typeof document === "undefined" ? 0 : undefined);
    const known = grammars.map(named);
    this.#shiki = createShikiPrimitive({
      engine: createGrammarEngine({
        compiled: options.compiled,
        translate: options.translate,
        forgiving: !options.strict,
        onPattern: options.onPattern,
      }),
      themes: [createCssVariablesTheme({ name: THEME, variablePrefix: PREFIX, fontStyle: true })],
      langs: known.map((g) => ({ ...g, unbalancedBracketSelectors: LITERALS })) as never,
    });
    const { theme, colorMap } = this.#shiki.setTheme(THEME);
    this.#roles = colorMap.map(
      (c) => ROLE_OF.exec(theme.colorReplacements?.[c?.toLowerCase()] ?? "")?.[1],
    );
    for (const g of known) {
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
   * first), and the state after this one. Lines never contain "\n". `literals`: where the line's text is a
   * character's, a number's or a string's mark, so that a bracket there is none.
   * A name that no loaded grammar has throws, but for those of plain text (`text`, `plaintext`, `txt`,
   * `plain`, and no name, ""): such a line is one token without a class.
   */
  tokenizeLine(
    language: string,
    line: string,
    state: GrammarState | undefined,
  ): {
    tokens: Token[];
    literals: { from: number; to: number }[];
    state: GrammarState | undefined;
  } {
    const tokens: Token[] = [];
    const literals: { from: number; to: number }[] = [];
    if (line === "") return { tokens, literals, state };
    const name = this.#names.get(language) ?? language;
    if (isPlainLang(name) && !this.#shiki.getLoadedLanguages().includes(name))
      return { tokens: [{ from: 0, to: line.length, classes: "" }], literals, state };
    const grammar = this.#shiki.getLanguage(name);
    const found = grammar.tokenizeLine2(line, state ?? null, this.#timeLimit ?? 500);
    // Two numbers for each token: where it starts, and what it is.
    const read = found.tokens;
    let before: number | undefined;
    for (let i = 0; i < read.length; i += 2) {
      const from = read[i] as number;
      const to = read[i + 2] ?? line.length;
      const metadata = read[i + 1] as number;
      if (from === to) continue;
      if (!(metadata & HAS_BRACKETS)) literals.push({ from, to });
      // Text that differs in its brackets alone is one token.
      const looks = metadata & ~HAS_BRACKETS;
      const last = tokens.at(-1);
      if (last && looks === before) last.to = to;
      else {
        const classes = classesOf(this.#roles[colourOf(metadata)], fontStyleOf(metadata));
        tokens.push({ from, to, classes });
      }
      before = looks;
    }
    return { tokens, literals, state: found.ruleStack };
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

  /**
   * `code` as nodes for a view: a text node for plain text and a `<span class>` for a coloured
   * token, each built as text, never markup (D112), and a mark for a character that turns the
   * letters after it (D242). A fragment of `document`, so
   * only where there is one.
   */
  spans(language: string, code: string, doc: Document = document): DocumentFragment {
    const fragment = doc.createDocumentFragment();
    let at = 0;
    for (const t of this.tokenize(language, code)) {
      if (t.from > at) fragment.append(...codeText(code.slice(at, t.from), doc));
      const text = codeText(code.slice(t.from, t.to), doc);
      if (t.classes) {
        const span = doc.createElement("span");
        span.className = t.classes;
        span.append(...text);
        fragment.append(span);
      } else fragment.append(...text);
      at = t.to;
    }
    if (at < code.length) fragment.append(...codeText(code.slice(at), doc));
    return fragment;
  }

  /** `code` as HTML: spans with classes, text escaped, the marks of `spans()`, no style attributes. */
  toHtml(language: string, code: string): string {
    const textHtml = (from: number, to?: number) => turnsHtml(escapeHtml(code.slice(from, to)));
    let html = "";
    let at = 0;
    for (const t of this.tokenize(language, code)) {
      if (t.from > at) html += textHtml(at, t.from);
      const text = textHtml(t.from, t.to);
      html += t.classes ? `<span class="${t.classes}">${text}</span>` : text;
      at = t.to;
    }
    return html + textHtml(at);
  }
}

/** The translator, its own chunk (`highlight-translate`), loaded once and only for a grammar that needs it. */
const TRANSLATOR = { load: () => import("./highlight-translate-lazy.ts").then((m) => m.translate) };
let translator: Promise<Translate> | undefined;
function loadTranslator(): Promise<Translate> {
  translator ??= TRANSLATOR.load().catch((error: unknown) => {
    // The next ask loads it anew (D247), and so below.
    translator = undefined;
    throw error;
  });
  return translator;
}

/**
 * How a grammar's patterns become expressions: the compiled form the grammar was read from,
 * if it builds, else the translator (one console note when a form does not build). A grammar
 * with no rules, a foreign package's, needs neither. A page whose grammars are all compiled
 * never fetches the translator (D121).
 */
export async function highlighterFrom(source: GrammarSource, id: string): Promise<Highlighter> {
  const { grammar, compiledForm } = source;
  if (!hasPatterns(grammar)) return new Highlighter([grammar]);
  if (compiledForm !== undefined) {
    try {
      return new Highlighter([grammar], { compiled: readCompiled(compiledForm) });
    } catch (error) {
      console.info(
        `paidia: ${id}: the compiled grammar is not used, its patterns are translated (${
          error instanceof Error ? error.message : String(error)
        })`,
      );
    }
  }
  return new Highlighter([grammar], { translate: await loadTranslator() });
}

const made = new WeakMap<object, Promise<Highlighter>>();

/**
 * The highlighter of a package the package index loaded, made on first use and kept with the
 * entry: the grammar is fetched now (`grammarSource`, checked against the manifest's hash),
 * and its patterns made into expressions.
 */
export function highlighterOf(entry: {
  manifest: { id: string };
  grammarSource: () => Promise<GrammarSource>;
}): Promise<Highlighter> {
  let highlighter = made.get(entry.grammarSource);
  if (!highlighter) {
    highlighter = entry
      .grammarSource()
      .then((source) => highlighterFrom(source, entry.manifest.id));
    made.set(entry.grammarSource, highlighter);
    highlighter.catch(() => made.delete(entry.grammarSource));
  }
  return highlighter;
}

export { escapeHtml };
