/**
 * A package's grammar as data (docs/plan.md D9, D51, D111, D121): fetched from the package
 * when something first highlights, not before (`PackageEntry.grammarSource`), checked against
 * the sha256 its manifest lists, and parsed as JSON, never run. A package with a compiled form
 * is read from that file alone, which holds the grammar.
 *
 * What turns its patterns into expressions is the highlighter's business, which lives outside
 * the kernel (`core/highlight.ts`): the package index carries no highlighter and no translator, so
 * a page that only resolves names loads none, and a page that never highlights fetches no
 * grammar.
 */
import type { Manifest } from "../protocol/index.ts";
import { type Asked, fetchBytes, jsonOf } from "./fetched.ts";

/** A grammar as a package ships it: TextMate JSON with a name and a scopeName. */
export interface Grammar {
  name: string;
  scopeName: string;
  [key: string]: unknown;
}

/** What a package's grammar is, read: the grammar, and the compiled form it came from, if any (D121). */
export interface GrammarSource {
  grammar: Grammar;
  /** The compiled form the grammar was read from, as parsed JSON the highlighter's module reads. */
  compiledForm?: unknown;
}

/** How the package's directory is asked for a file (`askedOf`). */
type From = Pick<Asked, "pinned" | "get">;

/** A grammar file's bytes, checked against the hash the manifest lists (D51), as a grammar. */
async function fetchJson(
  url: URL,
  hash: string | undefined,
  path: string,
  from: From,
): Promise<unknown> {
  return jsonOf(url, path, await fetchBytes(url, { ...from, name: path, hash }));
}

/**
 * The package's grammar (D9, D51, D121). A package with a compiled form (the grammar with
 * its patterns made into expressions at build time) is read from that file alone: the
 * form holds the grammar, is checked against the hash the manifest lists, and must name the
 * grammar file the manifest lists. Without one, or if it is not usable (one console note),
 * the grammar file is fetched and checked against its own hash, and the highlighter
 * translates its patterns. With `pinned` in `from` (the site pinned the directory) a file without a hash
 * is refused (`fetched.ts`).
 */
export async function loadGrammar(
  manifest: Manifest,
  base: URL,
  from: From = {},
): Promise<GrammarSource> {
  const compiled = manifest.grammar.compiled;
  if (compiled) {
    try {
      const form = (await fetchJson(
        new URL(compiled.path, base),
        compiled.hash,
        compiled.path,
        from,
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
      from,
    )) as Grammar,
  };
}
