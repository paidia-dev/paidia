/**
 * Builds the elements: `node packages/element/build.ts <out> [<graph>]` writes into `<out>`
 *
 * - each file that a page or an export names: the rows of `modules.ts` with a `file`, scripts and
 *   sheets (`playground.css` colours `highlight()`'s HTML, D65; `static.css` is the static view's,
 *   D80);
 * - the modules those load with `import()`, and what several of them share, as chunks beside them:
 *   the bundler runs twice, first for `groups.ts` to see what each row loads;
 * - `chunks.json`, every script's SHA-384 and static imports, by which the loader checks each file
 *   before it runs (D88): `pinned.ts`. The last step reads the directory back and checks it.
 *
 * `<graph>`, if given, is a JSON file for the tools: which modules the bundler put in which file
 * (`Graph` in chunks.ts). It goes in no package and no built directory.
 */
import { readFile, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative } from "node:path";
import { build, type Plugin } from "vite";
import { hasSideEffects } from "./side-effects.ts";
import { type BuiltFile, chunkName, type Graph, sharedName, sharedNames } from "./chunks.ts";
import { groupsOf } from "./groups.ts";
import { MODULES, type ModuleSpec } from "./modules.ts";
import { noFramework } from "./no-framework.ts";
import { noNodeEntry } from "./no-node-entry.ts";
import { checkPinned, pinned } from "./pinned.ts";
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
    const twice = sharedNames(chunks.map(({ fileName }) => fileName));
    if (twice.length > 0)
      this.error(`two chunks have one name before their hashes: ${twice.join(", ")}`);
    for (const { fileName, facadeModuleId, moduleIds, imports } of chunks)
      graph[fileName] = {
        modules: moduleIds.map(pathOf),
        entries: moduleIds.filter((id) => id === facadeModuleId || lazy.has(id)).map(entryOf),
        imports,
      };
  },
});

/** Where the bundler writes, and the modules that share a file, each with the name of its group. */
interface Output {
  dir: string;
  groups: ReadonlyMap<string, string>;
}

/** Runs the bundler once and returns what it put in each file. Without `output` it writes nothing. */
async function bundle(output?: Output): Promise<Graph> {
  const graph: Record<string, BuiltFile> = {};
  const minify = process.env["PG_NOMINIFY"] === undefined;
  await build({
    configFile: false,
    logLevel: "warn",
    plugins: [
      noNodeEntry,
      noFramework,
      pinned(),
      account(graph),
      ...(minify ? [minifyRawCss] : []),
    ],
    // Module paths in the bundle stay under node_modules, never the store path it links to (D74).
    resolve: { preserveSymlinks: true },
    // The element's files sit in `element/` of the built directory: its packages are one level up.
    define: { __PAIDIA_BUILT__: "true" },
    build: {
      ...(output ? { outDir: output.dir, emptyOutDir: false } : { write: false }),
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
        // A chunk that takes one name through the kernel's one entry (`configure`, `catalog`) gets
        // that module, not the engine.
        treeshake: { moduleSideEffects: hasSideEffects },
        // A file of a group exports to the others what they take from it.
        ...(output ? { preserveEntrySignatures: "allow-extension" } : {}),
        output: {
          ...(output
            ? {
                codeSplitting: {
                  includeDependenciesRecursively: false,
                  groups: [
                    { name: (id) => output.groups.get(pathOf(id)) ?? null, debugName: "rows" },
                  ],
                },
              }
            : {}),
          entryFileNames: "[name].js",
          // A chunk is named after the module that enters it (`chunkName`), or the row whose entry
          // it holds; any other after its last module (`sharedName`).
          chunkFileNames: ({ facadeModuleId, moduleIds }) => {
            const held = moduleIds.map(entryOf);
            const entry =
              facadeModuleId !== null
                ? entryOf(facadeModuleId)
                : held.findLast((id) => ENTRIES.has(id));
            const name = entry === undefined ? sharedName(held.at(-1) ?? "") : chunkName(entry);
            return `${name}-[hash].js`;
          },
          // Library mode keeps whitespace in ES output, for a bundler's pure annotations.
          // These files go to browsers as they are (from a site, a CDN, the npm package's
          // `cdn/element/`), so they lose it too (D110).
          ...(minify ? { minify: true } : {}),
        },
      },
    },
  });
  return graph;
}

/** Builds the elements into `out`; returns what the bundler put in each file. */
export async function buildElement(out: string): Promise<Graph> {
  const graph = await bundle({ dir: out, groups: groupsOf(await bundle(), MODULES) });
  // The sheets are written in a readable source and shipped minified (D130).
  for (const { file, source } of FILES.filter(({ file }) => file.endsWith(".css")))
    await writeFile(join(out, file), await minifyCss(await readFile(source, "utf8")));
  checkPinned(out);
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
