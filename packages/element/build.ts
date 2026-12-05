/**
 * Builds the elements: `node packages/element/build.ts <out>` writes
 * `<out>/define.js` (registers the three elements as small shells) and
 * `<out>/index.js` (the classes), `<out>/highlight.js` (`highlight()`, no
 * engine and no Solid), `<out>/items.js` (items without a DOM) and `<out>/loader.js`
 * (`defineFrom()`, D88), with each element's implementation, the
 * editor, the language server client and the item views as chunks beside
 * them; `<out>/playground.css`, the
 * stylesheet a page links to colour `highlight()`'s HTML (D65); and
 * `<out>/static.css`, the static view's sheet (D80). Last, each lazy `import()` is
 * wrapped in the loader's guard and `<out>/chunks.json` lists every module's
 * SHA-384 and static imports (chunks.ts, D88).
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { copyFile } from "node:fs/promises";
import { join } from "node:path";
import solid from "@solidjs/vite-plugin";
import { build, type Plugin } from "vite";
import { guardDynamicImports, writeChunkTable } from "./chunks.ts";

/**
 * The minifier writes a lazy import's specifier as a template literal; the guard
 * (`chunks.ts`) wraps quoted ones, so they are quoted first. Then every lazy import of a
 * built module must be the guard's: a build that left one unchecked fails (D88, D110).
 */
function guardLazyImports(out: string): void {
  const files = readdirSync(out).filter((name) => name.endsWith(".js"));
  for (const name of files) {
    const source = readFileSync(join(out, name), "utf8");
    const quoted = source.replace(/(?<![\w$.])import\(`(\.\/[^`$\\"]+)`\)/g, 'import("$1")');
    if (quoted !== source) writeFileSync(join(out, name), quoted);
  }
  guardDynamicImports(out);
  for (const name of files) {
    const source = readFileSync(join(out, name), "utf8");
    const bare = /(?<![\w$.])(?<!\.then\(\(\) => )import\(\s*[`"']\.\//.exec(source);
    if (bare) throw new Error(`${name}: a lazy import the loader's guard does not check`);
  }
}

/**
 * `@codemirror/lsp-client` imports `marked` at its top; it gets a stand-in that fetches
 * the parser when the library client starts (packages/core/editor/marked.ts, D110).
 */
const markedStandIn: Plugin = {
  name: "paidia-marked-stand-in",
  enforce: "pre",
  resolveId(source, importer) {
    if (source === "marked" && importer?.includes("/@codemirror/lsp-client/"))
      return join(import.meta.dirname, "..", "core", "editor", "marked.ts");
    return null;
  },
};

export async function buildElement(out: string): Promise<void> {
  const minify = process.env["PG_NOMINIFY"] === undefined;
  await build({
    configFile: false,
    logLevel: "warn",
    plugins: [markedStandIn, solid()],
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
          items: join(import.meta.dirname, "items-api.ts"),
          loader: join(import.meta.dirname, "loader.ts"),
        },
        formats: ["es"],
      },
      rollupOptions: {
        output: {
          entryFileNames: "[name].js",
          chunkFileNames: "[name]-[hash].js",
          // Library mode keeps whitespace in ES output, for a bundler's pure annotations.
          // These files go to browsers as they are (from a site, a CDN, the npm package's
          // `cdn/element/`), so they lose it too (D110).
          ...(minify ? { minify: true } : {}),
        },
      },
    },
  });
  await copyFile(
    join(import.meta.dirname, "..", "solid", "playground.css"),
    join(out, "playground.css"),
  );
  await copyFile(join(import.meta.dirname, "static.css"), join(out, "static.css"));
  guardLazyImports(out);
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
