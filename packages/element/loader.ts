// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Loads the elements from a CDN with every file checked (docs/plan.md D88, D151):
 *
 *   <script type="importmap">{"imports":{"@paidia/core/":"https://cdn.jsdelivr.net/npm/@paidia/core@1.0.0/"}}</script>
 *
 *   import { defineFrom } from "@paidia/core/loader";
 *   const { configure } = await defineFrom(
 *     "https://cdn.jsdelivr.net/npm/@paidia/core@1.0.0/cdn/mapped/",
 *     { integrity: "sha384-…" },   // of mapped/chunks.json
 *   );
 *
 * `chunks.json` holds the SHA-384 of every module and the files each imports. The loader fetches
 * it with that `integrity`, then loads the graph the way a browser can check it: each module as
 * `<script type="module" integrity crossorigin>`, once its imports have loaded, stopping at the
 * first refusal, so each module is requested once, by its script, with its hash; then `import()`,
 * which the module map answers without another request. (A refused module leaves nothing in the
 * module map: an importer's script beside it would fetch it again by its bare import, unchecked,
 * in Chromium, Firefox and WebKit, measured 2026-12-17.) The editor and the other lazy chunks are
 * loaded the same way when they are first needed: the build puts their `import()` behind a guard
 * (`pinned.ts`) that this loader installs.
 *
 * The modules of `cdn/mapped/` import each other by a bare specifier, `<prefix><file>` (the
 * table's `prefix`), which the page's import map resolves. A module's relative imports would
 * resolve against the address its response came from, which a CDN may move by a redirect to a
 * copy elsewhere; a bare one resolves to the URL this loader loaded and checked, wherever the
 * importer's response came from. So the loader checks the map, not the responses: the prefix and
 * every file of the table must resolve into the table's directory, and no inline map may give the
 * prefix a scope. Otherwise, or without a map, it refuses and names the line to add. A table
 * without a prefix (`cdn/element/`, for a page's own origin) is refused.
 *
 * `chunks.json` may also list the frame documents, the theme sheets and the
 * message catalogues of the same release; `defineFrom` gives an inline frame its
 * document from that list (`frames: "inline"` or `"auto"`, `configure()`).
 *
 * The browser keeps one module per URL and answers a second request for it without
 * looking at `integrity`. So the checks hold only if nothing else loads a chunk's URL
 * first, and the loader closes the ways it can:
 *
 * - the guard refuses a lazy import of a URL no table lists, unless it is on the page's
 *   own origin; the checks sit on a global slot, one map for every copy of the loader;
 * - `define.js` must report that it ran from the table's directory (`paidiaModuleUrl`,
 *   `pinned.ts`);
 * - a `<link rel="modulepreload">` of a listed chunk without the table's `integrity` stops
 *   the load. The loader writes no preload itself.
 *
 * Trusted Types (docs/plan.md D122): a page that enforces them lists the one policy this file
 * makes, `paidia-loader`, in its `trusted-types` (`paidia headers --trusted-types`). Its
 * `createScriptURL` passes only a URL that a loaded chunk table lists, which is the one string
 * this file assigns to a script element's `src`. One policy for every copy of the loader.
 *
 * This file and its implementation, `loader-core.ts`, import no code from the framework (their one
 * other import is a type, erased by the build): the build makes them one small module under the permissive licence (MIT OR Apache-2.0, docs/plan.md D88), so
 * any page or tool may copy the built `loader.js`.
 */
import { type ChunkTable, checked, type Loaded, loadWith } from "./loader-core.ts";

export {
  type Asset,
  type ChunkEntry,
  ChunkError,
  type ChunkTable,
  catalogueOf,
  type DefineModule,
  type Loaded,
} from "./loader-core.ts";

/**
 * Loads `define.js` from `base` (the `mapped/` directory) as `table` describes it, with every
 * module checked, and gives the frame documents to `configure`.
 */
export function defineWith(base: string | URL, table: ChunkTable): Promise<Loaded> {
  return loadWith(base, table, (specifier) => import.meta.resolve(specifier));
}

/**
 * Fetches `chunks.json` from `base` (`cdn/mapped/`) with `integrity` and loads the elements as it
 * says (`defineWith`), from the directory the table came from after redirects, where the page's
 * import map must put the table's prefix.
 * `integrity` is required, as the release's text gives it for `cdn/mapped/chunks.json`
 * (docs/sites.md): one whole `sha384-<base64>`. A table nobody checked would pin nothing, and a
 * browser checks nothing for some other spellings (`SHA384-…`).
 */
export async function defineFrom(
  base: string | URL,
  options: { integrity: string },
): Promise<Loaded> {
  if (!/^sha384-[A-Za-z0-9+/]{64}$/.test(String(options?.integrity)))
    throw new TypeError(
      'defineFrom needs { integrity: "sha384-<base64>" } of chunks.json, as the release notes give it (docs/sites.md)',
    );
  const root = new URL(base, globalThis.location?.href);
  if (!root.pathname.endsWith("/")) root.pathname += "/";
  const response = await checked(new URL("chunks.json", root).href, options.integrity);
  // The directory the table came from after redirects: the import map names it.
  return defineWith(new URL(".", response.url || root), (await response.json()) as ChunkTable);
}
