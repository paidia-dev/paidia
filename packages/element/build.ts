/**
 * Builds the elements: `node packages/element/build.ts <out> [<graph>]` writes two directories into
 * `<out>`, one for the names that stay and one for the names that hold a hash, so that a host's rule for
 * each says how long a browser keeps its files (docs/plan.md D218):
 *
 * - `element/`: each file that a page or an export names, the rows of `modules.ts` with a `file`:
 *   scripts and sheets (`playground.css` colours `highlight()`'s HTML, D65; `static.css` is the static
 *   view's, D80);
 * - `chunks/`: the modules those load with `import()`, and what several of them share. The bundler runs
 *   twice, first for `groups.ts` to see what each row loads. Each file that is entered names every file
 *   it loads (`named.ts`);
 * - `element/chunks.json`, every script's SHA-384 and static imports (D88): `pinned.ts`. The last step
 *   reads both directories back and checks them.
 *
 * Beside them go `licenses.md` and `licenses.json`, the licences of the packages the files bundle, and the
 * framework's own two texts (`notices.ts`): whoever serves the files owes them (D235).
 * `packages/build/npm-mapped.ts` writes the same scripts for a page that loads them from another
 * origin with the loader (`cdn/mapped/`, D151).
 *
 * `<graph>`, if given, is a JSON file for the tools: which modules the bundler put in which file
 * (`Graph` in chunks.ts). It goes in no package and no built directory.
 */
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative } from "node:path";
import { build, type Plugin, type Rolldown } from "vite";
import { hasSideEffects } from "./side-effects.ts";
import {
  type BuiltFile,
  chunkName,
  fileAt,
  type Graph,
  sharedName,
  sharedNames,
  specifierFor,
} from "./chunks.ts";
import { constantsOf } from "./constants.ts";
import { groupsOf } from "./groups.ts";
import { MODULES, type ModuleSpec } from "./modules.ts";
import { unnamed } from "./named.ts";
import { noFramework } from "./no-framework.ts";
import { noNodeEntry } from "./no-node-entry.ts";
import {
  brotliLicence,
  type Licence,
  NOTICES,
  notices,
  OWN_LICENCES,
  renderNotices,
} from "./notices.ts";
import { checkPinned, importsOf, pinned } from "./pinned.ts";
import { scriptText } from "./script-text.ts";
import { minifyCss, minifyRawCss } from "./sheets.ts";

const PACKAGES = join(import.meta.dirname, "..");

/**
 * Where the bundler writes the licences of the packages it bundled, in the output directory; the
 * build adds the files that hold each (`buildElement`).
 */
const BUNDLED = "licenses.json";

const ROWS: readonly ModuleSpec[] = Object.values(MODULES);

/** The modules the rows name: the chunk that holds one is named after it. */
const ENTRIES = new Set(ROWS.map(({ entry }) => entry));

/** The files of `element/`, and the source of each. */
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

type Chunk = Pick<
  Rolldown.OutputChunk,
  "fileName" | "facadeModuleId" | "moduleIds" | "imports" | "dynamicImports" | "modules"
>;

/** A file of the output directory as the tables name it (`fileAt`). */
const nameOf = (output: string): string => fileAt(`../${output}`);

/** What the bundler put in each of `chunks`. */
function graphOf(
  { getModuleInfo }: Pick<Rolldown.PluginContext, "getModuleInfo">,
  chunks: readonly Chunk[],
): Graph {
  const lazy = new Set(
    chunks
      .flatMap(({ moduleIds }) => moduleIds)
      .flatMap((id) => getModuleInfo(id)?.dynamicallyImportedIds ?? []),
  );
  return Object.fromEntries(
    chunks.map(({ fileName, facadeModuleId, moduleIds, imports, dynamicImports, modules }) => [
      nameOf(fileName),
      {
        modules: moduleIds.map(pathOf),
        entries: moduleIds.filter((id) => id === facadeModuleId || lazy.has(id)).map(entryOf),
        imports: imports.map(nameOf),
        lazy: dynamicImports.map(nameOf),
        sizes: Object.fromEntries(
          moduleIds.map((id) => [pathOf(id), modules[id]?.renderedLength ?? 0]),
        ),
      },
    ]),
  );
}

/** Adds to each file that is entered an import of the files it loads deeper (`named.ts`). */
const named: Plugin = {
  name: "paidia-named",
  renderChunk(code, { fileName }, _options, { chunks }) {
    const file = nameOf(fileName);
    const deeper = unnamed(file, graphOf(this, Object.values(chunks)), MODULES);
    if (deeper.length === 0) return null;
    const lines = deeper.map((name) => `import "${specifierFor(name, file)}";`);
    return { code: [code, ...lines].join("\n"), map: null };
  },
};

/** Fills `graph` with what the bundler put in each file, and the imports each has as it ships. */
const account = (graph: Record<string, BuiltFile>): Plugin => ({
  name: "paidia-graph",
  generateBundle(_options, bundle) {
    const chunks = Object.values(bundle).filter((file) => file.type === "chunk");
    const twice = sharedNames(chunks.map(({ fileName }) => fileName));
    if (twice.length > 0)
      this.error(`two chunks have one name before their hashes: ${twice.join(", ")}`);
    Object.assign(graph, graphOf(this, chunks));
    // As the files ship, with what `named` added.
    for (const { fileName, code } of chunks) {
      const file = nameOf(fileName);
      (graph[file] as BuiltFile).imports = importsOf(code, file);
    }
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
      scriptText,
      ...(output ? [named] : []),
      pinned(),
      account(graph),
      ...(minify ? [minifyRawCss] : []),
    ],
    // Module paths in the bundle stay under node_modules, never the store path it links to (D74).
    resolve: { preserveSymlinks: true },
    define: constantsOf("cdn"),
    build: {
      ...(output ? { outDir: output.dir, emptyOutDir: false } : { write: false }),
      // The licence text and copyright of each package the files bundle (D150).
      license: { fileName: BUNDLED },
      // esbuild minifies the sheets, not Vite's default Lightning CSS: it keeps the `/*!` markers (D130).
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
      rolldownOptions: {
        // A chunk that takes one name through the kernel's one entry (`configure`, `packageIndex`) gets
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
          entryFileNames: "element/[name].js",
          // A chunk is named after the module that enters it (`chunkName`), or the row whose entry
          // it holds; any other after its last module (`sharedName`).
          chunkFileNames: ({ facadeModuleId, moduleIds }) => {
            const held = moduleIds.map(entryOf);
            const entry =
              facadeModuleId !== null
                ? entryOf(facadeModuleId)
                : held.findLast((id) => ENTRIES.has(id));
            const name = entry === undefined ? sharedName(held.at(-1) ?? "") : chunkName(entry);
            return `chunks/${name}-[hash].js`;
          },
          // Library mode keeps whitespace in ES output, for a bundler's pure annotations.
          // These files go to browsers as they are (from a site, a CDN, the npm package's `cdn/`),
          // so they lose it too (D110), with those annotations.
          ...(minify ? { minify: true, comments: { annotation: false } } : {}),
        },
      },
    },
  });
  return graph;
}

/**
 * Builds the elements into `out/element/` and `out/chunks/`; returns what the bundler put in each
 * file. Into `out` itself go the licences: `licenses.md` and `licenses.json` for the packages the
 * files bundle, and the framework's own two texts.
 */
export async function buildElement(out: string): Promise<Graph> {
  const graph = await bundle({ dir: out, groups: groupsOf(await bundle(), MODULES) });
  const bundled = join(out, BUNDLED);
  const licences = JSON.parse(await readFile(bundled, "utf8")) as Licence[];
  const list = notices([...licences, await brotliLicence()], graph);
  await writeFile(bundled, `${JSON.stringify(list, null, 2)}\n`);
  await writeFile(join(out, NOTICES), renderNotices(list));
  for (const file of OWN_LICENCES)
    await copyFile(join(PACKAGES, "..", file.replace(/\.txt$/, "")), join(out, file));
  // The sheets are written in a readable source and shipped minified (D130).
  for (const { file, source } of FILES.filter(({ file }) => file.endsWith(".css")))
    await writeFile(join(out, "element", file), await minifyCss(await readFile(source, "utf8")));
  checkPinned(join(out, "element"));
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
