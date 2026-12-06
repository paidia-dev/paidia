/**
 * Highlighting from a package's TextMate grammar (docs/plan.md D9), with
 * Shiki's tokenizer primitives (`@shikijs/primitive`: no HTML printer, no `hast`) and its
 * JavaScript regex engine: no WebAssembly, no eval, so it runs on a page under a strict
 * policy, before anything is activated. It is `paidia/highlight` (D112), off the static
 * path: `upgrade()` and the static view never load it.
 *
 * Colours are classes, never inline styles: Shiki's CSS-variables theme maps
 * scopes to a dozen roles (`var(--pg-token-keyword)`), and each role becomes
 * a class (`pg-t-keyword`), themed by the page's custom properties. One
 * table, three uses: the editor (line by line, `tokenizeLine`), static HTML
 * (`toHtml`) and code items.
 */
import { createCssVariablesTheme } from "@shikijs/core";
import {
  codeToTokensBase,
  createShikiPrimitive,
  getLastGrammarState,
  type ShikiPrimitive,
} from "@shikijs/primitive";
import { type Grammar, type PatternHolder, useResolver } from "../kernel/index.ts";
import { escapeHtml } from "./escape.ts";
import { createGrammarEngine, readCompiled, type Translate } from "./grammar-engine.ts";

export type { Grammar, Translate };

/** What the tokenizer carries from one line to the next. */
type GrammarState = NonNullable<ReturnType<typeof getLastGrammarState>>;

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

/** Whether a grammar has rules at all (a foreign package's has none: nothing to translate). */
const hasPatterns = (g: Grammar): boolean =>
  Boolean(g["repository"]) || (Array.isArray(g["patterns"]) && g["patterns"].length > 0);

export class Highlighter {
  readonly #shiki: ShikiPrimitive;
  readonly #names = new Map<string, string>();

  /**
   * A pattern becomes an expression from `compiled` (the grammars' compiled forms, built
   * at build time) or by `translate`; a grammar with patterns needs one of the two
   * (the catalogue's entry carries it, `highlighterOf`; `loadTranslator()` gives the
   * translator). `strict` refuses a grammar with a rule that cannot become an expression
   * (the conformance kit); pages are forgiving and skip such rules (D121).
   */
  constructor(
    grammars: readonly Grammar[],
    options: {
      strict?: boolean;
      compiled?: ReadonlyMap<string, RegExp> | undefined;
      translate?: Translate | undefined;
      /** The patterns asked for, one by one (the kit). */
      onPattern?: ((pattern: string) => void) | undefined;
    } = {},
  ) {
    if (!options.compiled && !options.translate && grammars.some(hasPatterns))
      throw new Error("a highlighter needs `compiled` patterns or a `translate` function (D121)");
    this.#shiki = createShikiPrimitive({
      engine: createGrammarEngine({
        compiled: options.compiled,
        translate: options.translate,
        forgiving: !options.strict,
        onPattern: options.onPattern,
      }),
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
    const lines = codeToTokensBase(this.#shiki, line, {
      lang: language,
      theme: THEME,
      ...(state ? { grammarState: state } : {}),
    });
    const tokens: Token[] = [];
    for (const t of lines[0] ?? []) {
      const classes = classesOf(t.color, t.fontStyle);
      tokens.push({ from: t.offset, to: t.offset + t.content.length, classes });
    }
    return { tokens, state: getLastGrammarState(this.#shiki, lines) };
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
   * token, each built with `textContent`, never markup (D112). A fragment of `document`, so
   * only where there is one.
   */
  spans(language: string, code: string, doc: Document = document): DocumentFragment {
    const fragment = doc.createDocumentFragment();
    let at = 0;
    for (const t of this.tokenize(language, code)) {
      if (t.from > at) fragment.append(code.slice(at, t.from));
      const text = code.slice(t.from, t.to);
      if (t.classes) {
        const span = doc.createElement("span");
        span.className = t.classes;
        span.textContent = text;
        fragment.append(span);
      } else fragment.append(text);
      at = t.to;
    }
    if (at < code.length) fragment.append(code.slice(at));
    return fragment;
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
/** How each catalogue grammar's patterns become expressions, filed by `resolvePatterns`. */
const patternsOf = new WeakMap<
  Grammar,
  { compiled: ReadonlyMap<string, RegExp> } | { translate: Translate }
>();

/**
 * The highlighter of a package the catalogue loaded (`kernel/grammar.ts` checks and parses
 * its grammar), made on first use and kept with the grammar.
 */
export function highlighterOf(entry: { grammarData: Grammar }): Highlighter {
  let highlighter = made.get(entry.grammarData);
  if (!highlighter) {
    highlighter = new Highlighter([entry.grammarData], patternsOf.get(entry.grammarData));
    made.set(entry.grammarData, highlighter);
  }
  return highlighter;
}

const hex = async (bytes: ArrayBuffer): Promise<string | undefined> => {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return undefined;
  const digest = new Uint8Array(await subtle.digest("SHA-256", bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
};

/**
 * The compiled patterns of an entry's grammar (D121): the form the manifest lists, fetched
 * from the package, checked against the hash the manifest lists, as the grammar is, and
 * against the grammar file it names, then read as data (`readCompiled`: the closed shape,
 * each pattern built with `new RegExp(source, flags)`). Undefined, with one console note, if
 * any step fails.
 */
async function fetchCompiled(
  entry: PatternHolder,
): Promise<ReadonlyMap<string, RegExp> | undefined> {
  const source = entry.compiledSource;
  if (!source) return undefined;
  try {
    const response = await fetch(source.url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    const own = await hex(bytes);
    if (own !== undefined && source.hash !== undefined && own !== source.hash)
      throw new Error("its sha256 differs from the manifest's");
    const form = JSON.parse(new TextDecoder().decode(bytes)) as { grammar?: unknown };
    if (source.grammar !== undefined && form.grammar !== source.grammar)
      throw new Error("it was made for another grammar file");
    return readCompiled(form);
  } catch (error) {
    console.info(
      `paidia: ${entry.manifest.id}: the compiled grammar is not used, its patterns are translated (${
        error instanceof Error ? error.message : String(error)
      })`,
    );
    return undefined;
  }
}

/** The translator, its own chunk (`highlight-translate`), loaded once and only for a grammar that needs it. */
let translator: Promise<Translate> | undefined;
function loadTranslator(): Promise<Translate> {
  translator ??= import("./highlight-translate.ts").then((m) => m.translate);
  return translator;
}

/**
 * Registers with the catalogue how a grammar's patterns become expressions: the compiled
 * form if the package has a usable one, else the translator. A grammar is resolved before
 * anything asks `highlighterOf` for its highlighter (`patternsReady`), and a page whose grammars are all
 * compiled never fetches the translator (D121).
 */
export async function resolvePatterns(entry: PatternHolder): Promise<void> {
  const compiled = await fetchCompiled(entry);
  patternsOf.set(
    entry.grammarData,
    compiled ? { compiled } : { translate: await loadTranslator() },
  );
}
/**
 * Resolves when the entries that were waiting for this module have their patterns: a caller
 * that loads this module awaits it before `highlighterOf` (a top-level await here would
 * split the chunks of every importer).
 */
export const patternsReady: Promise<void> = useResolver(resolvePatterns);

export { escapeHtml };
