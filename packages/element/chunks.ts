/**
 * What the build of the elements says of its files, for the loader, the tools and the checks: the
 * table that pins them (`chunks.json`, docs/plan.md D88; `pinned.ts` writes it), the names of the
 * chunks, and which modules each file holds. Nothing here builds: `sizes.ts`, which a language's
 * own checks run, imports it.
 */
import { createHash } from "node:crypto";
import { basename, posix } from "node:path";
import type { Asset, ChunkEntry, ChunkTable } from "./loader-core.ts";
import type { ModuleSpec } from "./modules.ts";

export type { Asset, ChunkEntry, ChunkTable };

/** The symbol under which the loader leaves its guard (a global, so every copy of a chunk finds it). */
export const GUARD = "paidia.guard";

/**
 * Where the chunks are, for the tables: they name a file by its path from `element/`, as a row's
 * `file` does (`define.js`, `../chunks/editor-<hash>.js`, `../embed.js`).
 */
export const CHUNKS = "../chunks/";

/** The file that `path` leads to from the script `file`, or from `element/`, as the tables name it. */
export const fileAt = (path: string, file = "."): string =>
  posix.relative("/element", posix.resolve("/element", posix.dirname(file), path));

/** The specifier by which the script `from` imports `file`. */
export function specifierFor(file: string, from: string): string {
  const path = posix.relative(
    posix.resolve("/element", posix.dirname(from)),
    posix.resolve("/element", file),
  );
  return path.startsWith("../") ? path : `./${path}`;
}

/**
 * The name of the chunk that holds the module `entry` (a path below `packages/`, or an npm
 * package's name), before its hash: the file's own name, the package's without its scope. A
 * switch's page side, `sandbox/<switch>/page.ts` (D119), is `sandbox-<switch>`: every switch has a
 * `page.ts`, and the check of the default sandbox finds them by that name.
 */
export function chunkName(entry: string): string {
  const switchPage = /^sandbox\/([a-z-]+)\/page\.ts$/.exec(entry);
  return switchPage ? `sandbox-${switchPage[1]}` : basename(entry, ".ts");
}

/**
 * The name of a chunk that no `import()` enters, whose last module is `module`: its whole path,
 * `core/controls/index.ts` as `core.controls`, so it is not the name of an entry.
 */
export const sharedName = (module: string): string =>
  module
    .replace(/(\/index)?\.[jt]s$/, "")
    .replaceAll(/[^\w-]+/g, ".")
    .replace(/^\./, "");

/** The names that two of `files` have before their hashes: a name is one chunk's. */
export function sharedNames(files: readonly string[]): string[] {
  const names = files.flatMap((file) => /([^/]+)-[\w-]{8}\.js$/.exec(file)?.[1] ?? []);
  return [...new Set(names.filter((name, i) => names.indexOf(name) !== i))];
}

/** What the bundler put in a file of the elements. A module is a path below `packages/` or `node_modules/`. */
export interface BuiltFile {
  /** The modules it holds. */
  modules: string[];
  /** Those among them that an `import()` or a page enters it by. */
  entries: string[];
  /** The files it imports statically. */
  imports: string[];
  /** The files it imports with `import()`. */
  lazy?: string[];
  /** The length of each module's code as the bundler rendered it, before minifying, by module. */
  sizes?: Record<string, number>;
}

/** The bundler's account of a build, by file (`CHUNKS` says how one is named). For the tools: it is in no built directory. */
export type Graph = Readonly<Record<string, BuiltFile>>;

/** Whether `module` of a graph is a row's `entry`: the path itself, or a file of the npm package. */
export const isEntry = (module: string, entry: string): boolean =>
  module === entry || module.includes(`node_modules/${entry}/`);

/** Adds `start` and every file it imports statically, at any depth, to `seen`. */
export function closure(
  start: string,
  files: Readonly<Record<string, { readonly imports: readonly string[] }>>,
  seen: Set<string> = new Set(),
): Set<string> {
  if (seen.has(start)) return seen;
  seen.add(start);
  for (const name of files[start]?.imports ?? []) closure(name, files, seen);
  return seen;
}

/** The modules that the module `name` needs, and those that they need. */
export function needsOf(
  name: string,
  modules: Readonly<Record<string, ModuleSpec>>,
  seen: Set<string> = new Set(),
): Set<string> {
  for (const need of modules[name]?.needs ?? [])
    if (!seen.has(need)) {
      seen.add(need);
      needsOf(need, modules, seen);
    }
  return seen;
}

/** A Subresource Integrity value of a file. */
export const sri = (bytes: Uint8Array | string, algorithm: "sha256" | "sha384" = "sha384") =>
  `${algorithm}-${createHash(algorithm).update(bytes).digest("base64")}`;
