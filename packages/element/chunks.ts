/**
 * What the build of the elements says of its files, for the loader, the tools and the checks: the
 * table that pins them (`chunks.json`, docs/plan.md D88; `pinned.ts` writes it), the names of the
 * chunks, and which modules each file holds. Nothing here builds: `sizes.ts`, which a language's
 * own checks run, imports it.
 */
import { createHash } from "node:crypto";
import { basename } from "node:path";
import type { Asset, ChunkEntry, ChunkTable } from "./loader.ts";

export type { Asset, ChunkEntry, ChunkTable };

/** The symbol under which the loader leaves its guard (a global, so every copy of a chunk finds it). */
export const GUARD = "paidia.guard";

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

/** What the bundler put in a file of the elements. A module is a path below `packages/` or `node_modules/`. */
export interface BuiltFile {
  /** The modules it holds. */
  modules: string[];
  /** Those among them that an `import()` or a page enters it by. */
  entries: string[];
  /** The files it imports statically, and by `import()`. */
  imports: string[];
  dynamicImports: string[];
}

/** The bundler's account of a build, by file. For the tools: it is in no built directory. */
export type Graph = Readonly<Record<string, BuiltFile>>;

/** A Subresource Integrity value of a file. */
export const sri = (bytes: Uint8Array | string, algorithm: "sha256" | "sha384" = "sha384") =>
  `${algorithm}-${createHash(algorithm).update(bytes).digest("base64")}`;
