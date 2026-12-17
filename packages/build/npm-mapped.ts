/**
 * Writes `cdn/mapped/` of `@paidia/core` (docs/plan.md D151) from the built `cdn/element/`: the
 * same scripts for a page that loads them from another origin with the loader, each specifier
 * between them `@paidia/core/cdn/mapped/<file>`, which the page's import map resolves
 * (`writeMapped` in `packages/element/pinned.ts`). The prefix is the core package's registry name
 * (`names.core`), so a rename moves it; the table records it, and the loader and
 * `paidia headers --importmap` read it there.
 *
 *   node packages/build/npm-mapped.ts <element-dir> <mapped-dir>
 */
import { writeMapped } from "../element/pinned.ts";
import { names } from "./npm-common.ts";

/** The prefix of the mapped files' specifiers. */
export const MAPPED_PREFIX = `${names.core}/cdn/mapped/`;

/** Writes `mapped` from `element`, with the core package's prefix. */
export const writeCoreMapped = (element: string, mapped: string) =>
  writeMapped(element, mapped, MAPPED_PREFIX);

if (import.meta.main) {
  const [element, mapped] = process.argv.slice(2);
  if (!element || !mapped) {
    console.error("usage: npm-mapped.ts <element-dir> <mapped-dir>");
    process.exit(2);
  }
  writeCoreMapped(element, mapped);
}
