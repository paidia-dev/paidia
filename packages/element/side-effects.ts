// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Which files of the npm package do something when they are imported: the `sideEffects` of its
 * package.json (`packages/build/npm.ts` writes it), and the same answer for a build that reads
 * the sources. A site's bundler drops any other module that nobody takes a name from; so do the
 * elements' build and the one of the tested page `headless`.
 *
 * A module that does something to another one is in the list (`packages/build/npm-check.ts` reads
 * every file of `dist/` for a statement that runs when it loads). One that the list leaves out may
 * do something that only the users of its exports would miss: `core/model/model.ts` gives its own
 * class a `[Symbol.dispose]`.
 */
import { basename, isAbsolute, join, relative } from "node:path";

const PACKAGES = join(import.meta.dirname, "..");

/** As package.json has it: a pattern with no slash is a file's name, in any directory. */
export const SIDE_EFFECTS = [
  "*.css",
  // Defines the elements.
  "./dist/element/define.js",
  // Gives the package index the gate a renderer passes (D119).
  "./dist/kernel/registry.js",
  // Each sets up the worker thread it runs in.
  "./dist/conformance/node-worker.js",
  "./dist/conformance/node-nested.js",
  "./dist/conformance/node-blobs.js",
  // A built file holds many modules.
  "./cdn/**",
] as const;

/**
 * Whether the module `id` of a bundler does something when it is imported: for a source under
 * `packages/`, whether the package lists the file it is published as, `packages/a/b.ts` as
 * `./dist/a/b.js`; for any other module, yes.
 */
export function hasSideEffects(id: string): boolean {
  const path = isAbsolute(id) ? relative(PACKAGES, id) : "..";
  if (path.startsWith("..")) return true;
  const published = `./dist/${path.replace(/\.ts$/, ".js")}`;
  return SIDE_EFFECTS.some((pattern) =>
    pattern.startsWith("*") ? basename(path).endsWith(pattern.slice(1)) : pattern === published,
  );
}
