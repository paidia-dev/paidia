/**
 * Writes `cdn/mapped/` of `@paidia/core` (docs/plan.md D151) from the built `cdn/element/` and
 * `cdn/chunks/`: the same scripts for a page that loads them from another origin with the loader, each specifier
 * between them `@paidia/core/cdn/mapped/<file>`, which the page's import map resolves
 * (`writeMapped` in `packages/element/pinned.ts`). The prefix is the core package's registry name
 * (`names.core`), so a rename moves it; the table records it, and the loader and
 * `paidia headers --importmap` read it there.
 *
 *   node packages/build/npm-mapped.ts <cdn-dir>
 */
import { join } from "node:path";
import { writeMapped } from "../element/pinned.ts";
import { names } from "./npm-common.ts";

/** The prefix of the mapped files' specifiers. */
export const MAPPED_PREFIX = `${names.core}/cdn/mapped/`;

/** Writes `mapped/` into `cdn` from its `element/` and `chunks/`, with the core package's prefix. */
export const writeCoreMapped = (cdn: string) =>
  writeMapped(cdn, join(cdn, "mapped"), MAPPED_PREFIX);

if (import.meta.main) {
  const [cdn] = process.argv.slice(2);
  if (!cdn) {
    console.error("usage: npm-mapped.ts <cdn-dir>");
    process.exit(2);
  }
  writeCoreMapped(cdn);
}
