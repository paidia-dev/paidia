/**
 * Builds the elements: `node packages/element/build.ts <out>` writes
 * `<out>/define.js` (registers the four elements as small shells) and
 * `<out>/index.js` (the classes), `<out>/highlight.js` (`highlight()`, no
 * engine and no Solid), `<out>/highlight-build.js` (`paidia/highlight`: the same with the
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
import { copyFile } from "node:fs/promises";
import { join } from "node:path";
import solid from "@solidjs/vite-plugin";
import { build } from "vite";
import { guardDynamicImports, inlineTinyChunks, writeChunkTable } from "./chunks.ts";
import { noNodeEntry } from "./no-node-entry.ts";

export async function buildElement(out: string): Promise<void> {
  const minify = process.env["PG_NOMINIFY"] === undefined;
  await build({
    configFile: false,
    logLevel: "warn",
    plugins: [solid(), noNodeEntry],
    // Module paths in the bundle stay under node_modules, never the store path it links to (D74).
    resolve: { preserveSymlinks: true },
    // The element's files sit in `element/` of the built directory: its packages are one level up.
    define: { __PAIDIA_BUILT__: "true" },
    build: {
      outDir: out,
      emptyOutDir: false,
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
        // The kernel's modules run nothing when imported (D111): a chunk that imports one name
        // through its one entry (`configure`, `catalog`) gets that module, not the engine.
        treeshake: {
          moduleSideEffects: (id: string) => !/\/packages\/(kernel|protocol)\//.test(id),
        },
        output: {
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
  await copyFile(
    join(import.meta.dirname, "..", "view", "playground.css"),
    join(out, "playground.css"),
  );
  await copyFile(join(import.meta.dirname, "static.css"), join(out, "static.css"));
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
