/**
 * Builds the elements: `node packages/element/build.ts <out> [<graph>]` writes into `<out>`
 *
 * - each file that a page or an export names: the rows of `modules.ts` with a `file`, scripts and
 *   sheets (`playground.css` colours `highlight()`'s HTML, D65; `static.css` is the static view's,
 *   D80);
 * - the modules those load with `import()`, and what several of them share, as chunks beside them;
 * - `chunks.json`, every script's SHA-384 and static imports (D88), written last, when each lazy
 *   `import()` is wrapped in the loader's guard (chunks.ts).
 *
 * `<graph>`, if given, is a JSON file for the tools: which modules the bundler put in which file
 * (`Graph` in chunks.ts). It goes in no package and no built directory.
 */
import { readFile, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative } from "node:path";
import { build, type Plugin } from "vite";
import {
  type BuiltFile,
  chunkName,
  type Graph,
  guardDynamicImports,
  inlineTinyChunks,
  writeChunkTable,
} from "./chunks.ts";
import { MODULES, type ModuleSpec } from "./modules.ts";
import { noFramework } from "./no-framework.ts";
import { noNodeEntry } from "./no-node-entry.ts";
import { minifyCss, minifyRawCss } from "./sheets.ts";

const PACKAGES = join(import.meta.dirname, "..");

const ROWS: readonly ModuleSpec[] = Object.values(MODULES);

/** The modules the rows name: the chunk that holds one is named after it. */
const ENTRIES = new Set(ROWS.map(({ entry }) => entry));

/** The files of the directory with a name of their own, and the source of each. */
const FILES = ROWS.flatMap(({ entry, file }) =>
  file !== undefined && file === basename(file) ? [{ file, source: join(PACKAGES, entry) }] : [],
);

/** A module of the bundler's, as the tools name it: a path below `packages/`, or from `node_modules/`. */
function pathOf(id: string): string {
  const npm = id.lastIndexOf("/node_modules/");
  if (npm >= 0) return id.slice(npm + 1);
  return isAbsolute(id) ? relative(PACKAGES, id) : id;
}

/** The same, as a row of `modules.ts` names an entry: an npm package by its name. */
const entryOf = (id: string): string =>
  /^node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(pathOf(id))?.[1] ?? pathOf(id);

/** Fills `graph` with what the bundler put in each file. */
const account = (graph: Record<string, BuiltFile>): Plugin => ({
  name: "paidia-graph",
  generateBundle(_options, bundle) {
    const chunks = Object.values(bundle).filter((file) => file.type === "chunk");
    const lazy = new Set(
      chunks
        .flatMap((chunk) => chunk.moduleIds)
        .flatMap((id) => this.getModuleInfo(id)?.dynamicallyImportedIds ?? []),
    );
    for (const { fileName, facadeModuleId, moduleIds, imports, dynamicImports } of chunks)
      graph[fileName] = {
        modules: moduleIds.map(pathOf),
        entries: moduleIds.filter((id) => id === facadeModuleId || lazy.has(id)).map(entryOf),
        imports,
        dynamicImports,
      };
  },
});

/**
 * The parse path's files, as groups of modules (paths below `packages/`):
 * - `playground`: the model and the playground view, with the frame protocol and the HTML sink
 *   the engines' frames use;
 * - `pane`: the pane's base (text and ANSI items, the item frame, the linker, the indicator),
 *   which `<paidia-output>` and `<paidia-items>` load without the kernel;
 * - `i18n`: the translator, with the English texts a first paint shows;
 * - `outputs`: the protocol's output schemas;
 * - `snapshot`: the output snapshot, with the item validators (`protocol/items.ts`; `paidia/items` shares them) and the
 *   ANSI parser (not in `outputs`, which a static page fetches);
 * - `catalog`: the catalogue, with the manifest's validators (a static page reads both).
 */
const GROUP_PATHS = {
  playground: [
    "protocol/blobs.ts",
    "data/chain.ts",
    "protocol/jsonrpc.ts",
    "protocol/methods.ts",
    "protocol/roles.ts",
    "kernel/admit.ts",
    "kernel/channel.ts",
    "data/encoding.ts",
    "kernel/probes.ts",
    "kernel/router.ts",
    "kernel/rpc.ts",
    "kernel/engine.ts",
    "kernel/sandbox.ts",
    "sandbox/index.ts",
    "kernel/switches.ts",
    "kernel/registry.ts",
    "kernel/connection.ts",
    "kernel/negotiation.ts",
    "core/changes.ts",
    "core/cells.ts",
    "core/model/internals.ts",
    "core/model/since.ts",
    "core/code-range.ts",
    "core/queries/capabilities.ts",
    "core/store.ts",
    "core/model/model.ts",
    "core/model/state.ts",
    "core/model/document.ts",
    "core/model/session.ts",
    "core/model/outputs.ts",
    "core/model/editor-attach.ts",
    "core/model/errors.ts",
    "core/model/hosts.ts",
    "core/model/tokens.ts",
    "core/model/types.ts",
    "core/facade.ts",
    "view/playground.ts",
    "element/playground.ts",
    "frame/messages.ts",
    "sandbox/frame/policy.ts",
    "kernel/html.ts",
  ],
  pane: ["view/pane.ts", "view/item.ts", "view/linker.ts", "view/indicator.ts", "core/ranges.ts"],
  // The translator and the texts of the first paint, one file (D130): `messages.ts`, with the whole
  // English catalogue and the checks, loads only for a language other than English.
  i18n: ["core/i18n.ts", "data/messages-base.ts"],
  outputs: ["protocol/schema.ts", "protocol/features.ts", "protocol/outputs.ts"],
  snapshot: ["data/snapshot.ts", "protocol/ansi.ts", "protocol/items.ts"],
  catalog: [
    "protocol/directory.ts",
    "protocol/freeze.ts",
    "kernel/frames.ts",
    "kernel/frozen.ts",
    "kernel/hash.ts",
    "kernel/grammar.ts",
    "kernel/catalog.ts",
    "protocol/manifest.ts",
  ],
};

const CHUNK_GROUPS = Object.entries(GROUP_PATHS).map(([name, paths]) => ({
  name,
  test: (id: string) => paths.some((path) => id.endsWith(`/packages/${path}`)),
}));

/** Builds the elements into `out`; returns what the bundler put in each file. */
export async function buildElement(out: string): Promise<Graph> {
  const graph: Record<string, BuiltFile> = {};
  const minify = process.env["PG_NOMINIFY"] === undefined;
  await build({
    configFile: false,
    logLevel: "warn",
    plugins: [noNodeEntry, noFramework, account(graph), ...(minify ? [minifyRawCss] : [])],
    // Module paths in the bundle stay under node_modules, never the store path it links to (D74).
    resolve: { preserveSymlinks: true },
    // The element's files sit in `element/` of the built directory: its packages are one level up.
    define: { __PAIDIA_BUILT__: "true" },
    build: {
      outDir: out,
      emptyOutDir: false,
      // Vite's default CSS minifier is Lightning CSS (MPL-2.0); the repository uses esbuild (D130).
      cssMinify: "esbuild",
      minify,
      target: "es2022",
      lib: {
        entry: Object.fromEntries(
          FILES.filter(({ file }) => file.endsWith(".js")).map(({ file, source }) => [
            basename(file, ".js"),
            source,
          ]),
        ),
        formats: ["es"],
      },
      rollupOptions: {
        // Groups that keep to their own modules (below) need entries free to gain exports.
        preserveEntrySignatures: "allow-extension",
        // The kernel's modules do nothing that a page taking none of their exports would miss (D111):
        // at most they freeze what they check with. Nor do the protocol's and the pure data's. So a
        // chunk that imports one name through the kernel's one entry (`configure`, `catalog`) gets
        // that module, not the engine.
        treeshake: {
          moduleSideEffects: (id: string) => !/\/packages\/(kernel|protocol|data)\//.test(id),
        },
        output: {
          // What a page always fetches together is one file (docs/plan.md D126). Rolldown
          // splits a module that a lazy view and the playground both reach into a file of its
          // own; the groups name the modules each parse-time file keeps, so a lazy view imports
          // them from the file already loaded.
          codeSplitting: { includeDependenciesRecursively: false, groups: CHUNK_GROUPS },
          entryFileNames: "[name].js",
          // A chunk is named after the module that enters it (`chunkName`); one the bundler split
          // off, after the row it holds the entry of, or as the bundler names it.
          chunkFileNames: ({ facadeModuleId, moduleIds }) => {
            const entry =
              facadeModuleId !== null
                ? entryOf(facadeModuleId)
                : moduleIds.map(entryOf).findLast((id) => ENTRIES.has(id));
            return `${entry === undefined ? "[name]" : chunkName(entry)}-[hash].js`;
          },
          // Library mode keeps whitespace in ES output, for a bundler's pure annotations.
          // These files go to browsers as they are (from a site, a CDN, the npm package's
          // `cdn/element/`), so they lose it too (D110).
          ...(minify ? { minify: true } : {}),
        },
      },
    },
  });
  // The sheets are written in a readable source and shipped minified (D130), hashed after.
  for (const { file, source } of FILES.filter(({ file }) => file.endsWith(".css")))
    await writeFile(join(out, file), await minifyCss(await readFile(source, "utf8")));
  // A split under 1.1 kB costs a request and a table entry for less than a copy adds (D112).
  inlineTinyChunks(out);
  guardDynamicImports(out);
  writeChunkTable(out);
  return graph;
}

if (import.meta.main) {
  const [out, graphFile] = process.argv.slice(2);
  if (!out) {
    console.error("usage: build.ts <out> [<graph>]");
    process.exit(2);
  }
  const graph = await buildElement(out);
  if (graphFile) await writeFile(graphFile, `${JSON.stringify(graph, null, 1)}\n`);
}
