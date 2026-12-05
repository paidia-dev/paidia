/**
 * A package's grammar as data (docs/plan.md D9, D51, D111): fetched from the package,
 * checked against the sha256 its manifest lists, and parsed as JSON, never run. The
 * highlighter that reads it lives outside the kernel (`core/highlight.ts`), so the
 * catalogue carries no highlighter: a page that only resolves names loads none.
 */
import type { Manifest } from "../protocol/index.ts";
import { checkHash, httpError } from "./hash.ts";

/** A grammar as a package ships it: TextMate JSON with a name and a scopeName. */
export interface Grammar {
  name: string;
  scopeName: string;
  [key: string]: unknown;
}

/** The package's grammar, checked against the manifest's hash (D51). */
export async function loadGrammar(manifest: Manifest, base: URL): Promise<Grammar> {
  const url = new URL(manifest.grammar.path, base);
  const response = await fetch(url);
  if (!response.ok) throw httpError(url, response.status);
  const bytes = await response.arrayBuffer();
  await checkHash(bytes, manifest.grammar.hash, manifest.grammar.path);
  return JSON.parse(new TextDecoder().decode(bytes)) as Grammar;
}
