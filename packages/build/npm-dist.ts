/**
 * The scripts of the npm package's `dist/` (docs/plan.md D135): the tree for a site's bundler.
 * `packages/a/b.ts` becomes `dist/a/b.js`, not minified, its comments kept.
 *
 *   node packages/build/npm-dist.ts <package-dir>
 *
 * One run of the bundler makes the model, the elements, the wrappers and the Node tools, so the
 * package holds each module once: `configure()` from `paidia` is the elements' own. It starts at
 * the package's exports and at the files that another file names by its path.
 *
 * - Every import of an npm package stays as it is written, and the site's bundler resolves it: the
 *   editor is built on the site's one copy of CodeMirror. The protocol and the worker library are
 *   such packages (`@paidia/protocol`, `@paidia/worker`).
 * - Every `import()` stays an `import()`, without the loader's guard: the site's bundler names and
 *   pins its own chunks.
 * - A sheet imported as text is a module beside its source: `view/playground.css.js`.
 *
 * The declarations are the compiler's (`tsconfig.npm.json`), and so is the Angular wrapper
 * (`tsconfig.npm-angular.json`).
 */
import { existsSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { build, type Plugin } from "vite";
import { noFramework } from "../element/no-framework.ts";
import { nodeEntryForNode } from "../element/no-node-entry.ts";
import { minifyRawCss } from "../element/sheets.ts";
import { hasSideEffects } from "../element/side-effects.ts";
import { scopedName } from "./npm-common.ts";
import { EXPORTS, targets } from "./npm-exports.ts";

const PACKAGES = join(import.meta.dirname, "..");

/** The modules that no import names: the command, a worker's script, what the Svelte components import. */
const BY_PATH = [
  "build/cli.ts",
  "conformance/node-worker.ts",
  "adapters/svelte/host.ts",
  "adapters/svelte/portals.ts",
];

/** The source of each script that the package exports, the Angular compiler's aside. */
const EXPORTED = targets(EXPORTS)
  .flatMap((path) => /^\.\/dist\/(?!adapters\/angular\/)(.+)\.js$/.exec(path)?.[1] ?? [])
  .map((path) => `${path}.ts`);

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

export async function buildDist(pkg: string): Promise<void> {
  await build({
    configFile: false,
    logLevel: "warn",
    plugins: [scoped, minifyRawCss, nodeEntryForNode, noFramework],
    resolve: { preserveSymlinks: true },
    // Not a built directory: the default base is `/paidia/`, wherever the site's bundler puts its chunks.
    define: { __PAIDIA_BUILT__: "false" },
    build: {
      // A library for Node and the browser: Vite rewrites no URL, worker or `import()` of it.
      ssr: true,
      outDir: join(pkg, "dist"),
      emptyOutDir: false,
      minify: false,
      target: "es2022",
      rollupOptions: {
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
        external: (id) => !/^[./\0]/.test(id) || id.endsWith(".svelte"),
        treeshake: {
          // An import of a package that gives a file nothing is dropped.
          moduleSideEffects: (id, external) => !external && hasSideEffects(id),
        },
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
