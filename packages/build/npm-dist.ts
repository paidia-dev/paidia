/**
 * The scripts of the npm packages' `dist/` (docs/plan.md D135, D148): the tree for a site's
 * bundler. `packages/a/b.ts` becomes `dist/a/b.js`, not minified, its comments kept.
 *
 *   node packages/build/npm-dist.ts <package-dir>
 *
 * One run of the bundler makes the model, the elements, the Node tools, the wrappers and the Astro
 * integration, so `@paidia/core` holds each module once: `configure()` from `@paidia/core` is the
 * elements' own. It starts at the exports of the core and of the framework packages, and at the
 * files that another file names by its path. `npm-framework.ts` then moves each framework
 * package's directory (`dist/adapters/<name>/`, `dist/astro/`) into its own package; those import
 * the core by its name, `@paidia/core/…`, which stays an import here.
 *
 * - Every import of an npm package stays as it is written, and the site's bundler resolves it: the
 *   editor is built on the site's one copy of CodeMirror. The protocol and the worker library are
 *   such packages (`@paidia/protocol`, `@paidia/worker`).
 * - Every `import()` stays an `import()`, without the loader's guard: the site's bundler names and
 *   pins its own chunks.
 * - A sheet imported as text is a module beside its source: `view/playground.css.js`.
 * - parse5, which reads a site's pages (`html.ts`), is the one package held here, in `build/parse5.js`:
 *   a site installs no parser for its build (D176). `dist/licenses.json` and `dist/licenses.md` are its
 *   notices, and those of brotli, whose decoder is in `kernel/brotli/unpacker.js` (D19): the script that a page hands
 *   to a sandbox frame, a finished text that a site's bundler leaves as it is.
 *
 * The declarations are the compiler's (`tsconfig.npm.json`), and so is the Angular wrapper
 * (`tsconfig.npm-angular.json`).
 */
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { build, type Plugin, type Rolldown } from "vite";
import { constantsOf } from "../element/constants.ts";
import { noFramework } from "../element/no-framework.ts";
import { nodeEntryForNode } from "../element/no-node-entry.ts";
import { brotliLicence, type Licence, renderNotices, UNPACKER_MODULE } from "../element/notices.ts";
import { scriptText } from "../element/script-text.ts";
import { minifyRawCss } from "../element/sheets.ts";
import { hasSideEffects } from "../element/side-effects.ts";
import { PACKAGES as ROWS, scopedName } from "./npm-common.ts";
import { EXPORTS, targets } from "./npm-exports.ts";

const PACKAGES = join(import.meta.dirname, "..");

/** The modules that no import names: the command, a worker's script, what the Svelte components import. */
const BY_PATH = [
  "build/cli.ts",
  "conformance/node-worker.ts",
  "conformance/node-nested.ts",
  "conformance/node-blobs.ts",
  "adapters/svelte/host.ts",
  "adapters/svelte/generated/specs.ts",
];

/** The source of each script that the packages export, the Angular compiler's aside. */
const EXPORTED = [
  ...targets(EXPORTS).flatMap((path) => /^\.\/dist\/(.+)\.js$/.exec(path)?.[1] ?? []),
  ...ROWS.filter((p) => p.builder === "framework" && p.id !== "angular").flatMap((p) =>
    targets(p.exports).flatMap((path) => {
      const file = /^\.\/dist\/(.+)\.js$/.exec(path)?.[1];
      return file === undefined ? [] : [`${p.holds}/${file}`];
    }),
  ),
].map((path) => `${path}.ts`);

/** An import of the protocol or of the worker library is one of its package. */
const scoped: Plugin = {
  name: "paidia-scoped",
  enforce: "pre",
  resolveId(source, importer) {
    if (importer === undefined || !source.startsWith(".")) return null;
    const name = scopedName(relative(PACKAGES, resolve(dirname(importer), source)));
    return name === undefined ? null : { id: name, external: true };
  },
};

/** The parser of pages as a module of `packages/build/`, and the import that names it. */
const PARSER = {
  name: "parse5",
  file: "build/parse5.js",
  takes: "defaultTreeAdapter, parse, parseFragment",
};

/** Writes the parser's one file, by a run of the bundler of its own; its notices go to `notices`. */
function parserIn(notices: string): Plugin {
  const id = join(PACKAGES, PARSER.file);
  const entry: Plugin = {
    name: "paidia-parser-entry",
    resolveId: (source) => (source === id ? id : null),
    load: (loaded) => (loaded === id ? `export { ${PARSER.takes} } from "${PARSER.name}";` : null),
  };
  return {
    name: "paidia-parser",
    enforce: "pre",
    resolveId: (source) => (source === PARSER.name ? id : null),
    async load(loaded) {
      if (loaded !== id) return null;
      const built = (await build({
        configFile: false,
        logLevel: "warn",
        plugins: [entry],
        resolve: { preserveSymlinks: true },
        ssr: { noExternal: true },
        build: {
          ssr: true,
          write: false,
          minify: false,
          target: "es2022",
          license: { fileName: "licenses.json" },
          rolldownOptions: { platform: "neutral", input: id },
        },
      })) as Rolldown.RolldownOutput;
      const [script] = built.output;
      const listed = built.output.find(({ fileName }) => fileName === "licenses.json");
      if (listed?.type !== "asset") throw new Error("the bundler listed no licences");
      const list = [
        ...(JSON.parse(String(listed.source)) as Licence[]).map((licence) => ({
          ...licence,
          files: [PARSER.file],
        })),
        { ...(await brotliLicence()), files: [UNPACKER_MODULE.replace(/ts$/, "js")] },
      ];
      await mkdir(notices, { recursive: true });
      await writeFile(join(notices, "licenses.json"), `${JSON.stringify(list, null, 2)}\n`);
      await writeFile(join(notices, "licenses.md"), renderNotices(list));
      return script.code;
    },
  };
}

export async function buildDist(pkg: string): Promise<void> {
  await build({
    configFile: false,
    logLevel: "warn",
    plugins: [
      scoped,
      parserIn(join(pkg, "dist")),
      minifyRawCss,
      scriptText,
      nodeEntryForNode,
      noFramework,
    ],
    resolve: { preserveSymlinks: true },
    define: constantsOf("dist"),
    build: {
      // A library for Node and the browser: Vite rewrites no URL, worker or `import()` of it.
      ssr: true,
      outDir: join(pkg, "dist"),
      emptyOutDir: false,
      minify: false,
      target: "es2022",
      rolldownOptions: {
        // Not Vite's choice for `ssr`, "node": the files for a page would import `node:module`.
        platform: "neutral",
        // A wrapper's "use client" stays the first line of its file (`npm-check.ts`).
        checks: { moduleLevelDirective: false },
        input: Object.fromEntries(
          [...new Set([...EXPORTED, ...BY_PATH])].map((path) => {
            const file = join(PACKAGES, path);
            if (!existsSync(file)) throw new Error(`the npm package exports ${path}: no such file`);
            return [path.replace(/\.ts$/, ""), file];
          }),
        ),
        external: (id) => (!/^[./\0]/.test(id) && id !== PARSER.name) || id.endsWith(".svelte"),
        treeshake: { moduleSideEffects: hasSideEffects },
        output: {
          preserveModules: true,
          preserveModulesRoot: PACKAGES,
          entryFileNames: ({ facadeModuleId }) =>
            facadeModuleId?.endsWith(".css?raw")
              ? `${relative(PACKAGES, facadeModuleId).replace("?raw", "")}.js`
              : "[name].js",
        },
      },
    },
  });
}

if (import.meta.main) {
  const [pkg] = process.argv.slice(2);
  if (!pkg) {
    console.error("usage: npm-dist.ts <package-dir>");
    process.exit(2);
  }
  await buildDist(pkg);
}
