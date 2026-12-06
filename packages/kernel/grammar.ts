/**
 * A package's grammar as data (docs/plan.md D9, D51, D111, D121): fetched from the package,
 * checked against the sha256 its manifest lists, and parsed as JSON, never run. A package with
 * a compiled form is read from that file alone, which holds the grammar.
 *
 * What turns its patterns into expressions is the highlighter's business, which lives outside
 * the kernel (`core/highlight.ts`): the catalogue carries no highlighter and no translator, so
 * a page that only resolves names loads none. When the highlighter's module loads it registers
 * a resolver (`useResolver`); the catalogue hands it each entry (those already made, and those
 * made later), and the resolver files the grammar's compiled patterns or the translator under
 * the grammar's data, which every view of the entry shares.
 */
import type { Manifest } from "../protocol/index.ts";
import { checkHash, httpError } from "./hash.ts";

/** A grammar as a package ships it: TextMate JSON with a name and a scopeName. */
export interface Grammar {
  name: string;
  scopeName: string;
  [key: string]: unknown;
}

/** A grammar pattern as a JavaScript regular expression; throws for one it cannot translate. */
export type Translate = (pattern: string) => RegExp;

/** What the highlighter's resolver reads of a catalogue entry. */
export interface PatternHolder {
  manifest: { id: string };
  /** The grammar's data: the key the resolver files its patterns under. */
  grammarData: Grammar;
  /**
   * The compiled form the grammar was read from (D121), as parsed JSON the highlighter's
   * module reads; undefined when the package has none or it was not usable.
   */
  compiledForm?: unknown;
}

let resolver: ((entry: PatternHolder) => Promise<void>) | undefined;
/** Entries made before the highlighter's module registered its resolver. */
const waiting = new Set<PatternHolder>();

/**
 * Registers the resolver (the highlighter's module does, when it loads) and runs it on the
 * entries already waiting. Settable once: a second call throws, so nothing replaces how a
 * page's grammars become expressions. Resolves when the waiting entries are done: a module
 * that exports this for its callers to await has its patterns before `highlighterOf` runs.
 */
export async function useResolver(resolve: (entry: PatternHolder) => Promise<void>): Promise<void> {
  if (resolver) throw new Error("the grammar resolver is already set");
  resolver = resolve;
  const entries = [...waiting];
  waiting.clear();
  await Promise.all(entries.map(resolve));
}

/** Has the resolver make an entry's patterns now, or when it registers; none if nobody highlights. */
export async function needPatterns(entry: PatternHolder): Promise<void> {
  if (resolver) await resolver(entry);
  else waiting.add(entry);
}

/** A grammar file's bytes, checked against the hash the manifest lists (D51), as a grammar. */
async function fetchJson(url: URL, hash: string | undefined, path: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw httpError(url, response.status);
  const bytes = await response.arrayBuffer();
  await checkHash(bytes, hash, path);
  return JSON.parse(new TextDecoder().decode(bytes));
}

/**
 * The package's grammar (D9, D51, D121). A package with a compiled form (the grammar with
 * its patterns made into expressions at build time) is read from that file alone: the
 * form holds the grammar, is checked against the hash the manifest lists, and must name the
 * grammar file the manifest lists. Without one, or if it is not usable (one console note),
 * the grammar file is fetched and checked against its own hash, and the highlighter
 * translates its patterns.
 */
export async function loadGrammar(
  manifest: Manifest,
  base: URL,
): Promise<{ grammar: Grammar; compiledForm?: unknown }> {
  const compiled = manifest.grammar.compiled;
  if (compiled) {
    try {
      const form = (await fetchJson(
        new URL(compiled.path, base),
        compiled.hash,
        compiled.path,
      )) as {
        compiled: unknown;
        grammar: unknown;
        definition: Grammar;
      };
      // Anything else that is wrong with it (no patterns, a bad flag) is the highlighter's to find.
      if (
        form.compiled !== 1 ||
        typeof form.definition.name !== "string" ||
        (manifest.grammar.hash !== undefined && form.grammar !== manifest.grammar.hash)
      )
        throw new Error("it is not the compiled form of this grammar");
      return { grammar: form.definition, compiledForm: form };
    } catch (error) {
      console.info(`paidia: ${manifest.id}: the compiled grammar is not used (${String(error)})`);
    }
  }
  return {
    grammar: (await fetchJson(
      new URL(manifest.grammar.path, base),
      manifest.grammar.hash,
      manifest.grammar.path,
    )) as Grammar,
  };
}
