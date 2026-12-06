/**
 * A package's grammar as data (docs/plan.md D9, D51, D111, D121): fetched from the package,
 * checked against the sha256 its manifest lists, and parsed as JSON, never run.
 *
 * What turns its patterns into expressions is the highlighter's business, which lives outside
 * the kernel (`core/highlight.ts`): the catalogue carries no highlighter, no compiled form and
 * no translator, so a page that only resolves names loads none. When the highlighter's module
 * loads it registers a resolver (`useResolver`); the catalogue hands it each entry (those
 * already made, and those made later), and the resolver files the grammar's compiled patterns
 * or the translator under the grammar's data, which every view of the entry shares.
 */
import type { Manifest } from "../protocol/index.ts";
import { checkHash, httpError, sha256 } from "./hash.ts";

/** A grammar as a package ships it: TextMate JSON with a name and a scopeName. */
export interface Grammar {
  name: string;
  scopeName: string;
  [key: string]: unknown;
}

/** A grammar pattern as a JavaScript regular expression; throws for one it cannot translate. */
export type Translate = (pattern: string) => RegExp;

/** Where a grammar's compiled form is, and what it must be made from (D121). */
export interface CompiledSource {
  url: string;
  /** sha256 of the form's file, hex, as the manifest lists it. */
  hash: string | undefined;
  /** sha256 of the grammar file the form must name, hex; undefined outside a secure context. */
  grammar: string | undefined;
}

/** What the highlighter's resolver reads of a catalogue entry. */
export interface PatternHolder {
  manifest: { id: string };
  /** The grammar's data: the key the resolver files its patterns under. */
  grammarData: Grammar;
  /** The compiled form the manifest lists, if any. */
  compiledSource?: CompiledSource | undefined;
}

let resolver: ((entry: PatternHolder) => Promise<void>) | undefined;
/** Entries made before the highlighter's module registered its resolver. */
const waiting = new Set<PatternHolder>();

/**
 * Registers the resolver (the highlighter's module does, when it loads) and runs it on the
 * entries already waiting. Resolves when they are done: a module that exports this for its callers to await has its
 * patterns before `highlighterOf` runs.
 */
export async function useResolver(resolve: (entry: PatternHolder) => Promise<void>): Promise<void> {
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

/** The package's grammar, checked against the manifest's hash (D51). */
export async function loadGrammar(
  manifest: Manifest,
  base: URL,
): Promise<{ grammar: Grammar; compiledSource?: CompiledSource }> {
  const url = new URL(manifest.grammar.path, base);
  const response = await fetch(url);
  if (!response.ok) throw httpError(url, response.status);
  const bytes = await response.arrayBuffer();
  await checkHash(bytes, manifest.grammar.hash, manifest.grammar.path);
  const grammar = JSON.parse(new TextDecoder().decode(bytes)) as Grammar;
  const compiled = manifest.grammar.compiled;
  return compiled
    ? {
        grammar,
        compiledSource: {
          url: new URL(compiled.path, base).href,
          hash: compiled.hash,
          grammar: await sha256(bytes),
        },
      }
    : { grammar };
}
