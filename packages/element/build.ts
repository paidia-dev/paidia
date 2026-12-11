/**
 * Builds the elements: `node packages/element/build.ts <out>` writes
 * `<out>/define.js` (registers the four elements as small shells) and
 * `<out>/index.js` (the classes), `<out>/highlight.js` (`highlight()`, no
 * engine), `<out>/highlight-build.js` (`paidia/highlight`: the same with the
 * build-time `Highlighter`, which holds the translator), `<out>/items.js` (items without a DOM) and `<out>/loader.js`
 * (`defineFrom()`, D88), with each element's implementation, the
 * editor (`editor`, and `editor-lsp` for the `full` rung), the language-server
 * session and the item views as chunks beside
 * them; `<out>/playground.css`, the
 * stylesheet a page links to colour `highlight()`'s HTML (D65); and
 * `<out>/static.css`, the static view's sheet (D80). Last, each lazy `import()` is
 * wrapped in the loader's guard and `<out>/chunks.json` lists every module's
 * SHA-384 and static imports (chunks.ts, D88).
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "vite";
import { guardDynamicImports, inlineTinyChunks, writeChunkTable } from "./chunks.ts";
import { minifyCss, minifyRawCss } from "./sheets.ts";
import { noNodeEntry } from "./no-node-entry.ts";
import { noFramework } from "./no-framework.ts";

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

export async function buildElement(out: string): Promise<void> {
  const minify = process.env["PG_NOMINIFY"] === undefined;
  await build({
    configFile: false,
    logLevel: "warn",
    plugins: [noNodeEntry, noFramework, ...(minify ? [minifyRawCss] : [])],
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
        entry: {
          define: join(import.meta.dirname, "define.ts"),
          index: join(import.meta.dirname, "index.ts"),
          highlight: join(import.meta.dirname, "highlight.ts"),
          "highlight-build": join(import.meta.dirname, "highlight-build.ts"),
          items: join(import.meta.dirname, "items-api.ts"),
          controls: join(import.meta.dirname, "controls.ts"),
          loader: join(import.meta.dirname, "loader.ts"),
        },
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
          // A switch's page side is `packages/sandbox/<switch>/page.ts` (D119): its chunk is
          // named `sandbox-<switch>`, not the file's own name, which every switch shares.
          chunkFileNames: (chunk) => {
            const switchPage = /\/packages\/sandbox\/([a-z-]+)\/page\.ts$/.exec(
              chunk.facadeModuleId ?? "",
            );
            return switchPage ? `sandbox-${switchPage[1]}-[hash].js` : "[name]-[hash].js";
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
  for (const [from, to] of [
    [join(import.meta.dirname, "..", "view", "playground.css"), "playground.css"],
    [join(import.meta.dirname, "static.css"), "static.css"],
  ] as const)
    await writeFile(join(out, to), await minifyCss(await readFile(from, "utf8")));
  // A split under 1.1 kB costs a request and a table entry for less than a copy adds (D112).
  inlineTinyChunks(out);
  guardDynamicImports(out);
  writeChunkTable(out);
}

if (import.meta.main) {
  const [out] = process.argv.slice(2);
  if (!out) {
    console.error("usage: build.ts <out>");
    process.exit(2);
  }
  await buildElement(out);
}
