/**
 * Builds the e2e harness page (`index.html`, `harness.js`) into a directory:
 * the script of `harness.ts`, bundled into one file so that the sandbox tests
 * can name every request the page makes. `tests/prepare.ts` calls it, and
 * `packages.test-harness` (modules/test-harness.nix) offers the result to a
 * language repository whose specs drive `window.harness`.
 *
 *   node tests/pages/build.ts <out>
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "vite";
import { noNodeEntry } from "../../packages/element/no-node-entry.ts";

export async function buildHarness(out: string): Promise<void> {
  await mkdir(out, { recursive: true });
  await build({
    configFile: false,
    logLevel: "warn",
    plugins: [noNodeEntry],
    resolve: { preserveSymlinks: true },
    build: {
      outDir: out,
      emptyOutDir: false,
      minify: false,
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, "harness.ts"),
        formats: ["es"],
        fileName: () => "harness.js",
      },
      // One file, so that the sandbox tests can name every request the page makes.
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  });
  await writeFile(
    join(out, "index.html"),
    [
      "<!doctype html>",
      '<html lang="en">',
      '<head><meta charset="utf-8"><title>Playgrounds e2e harness</title>',
      '<script type="module" src="/harness.js"></script></head>',
      "<body><main><h1>Playgrounds e2e harness</h1></main></body>",
      "</html>",
      "",
    ].join("\n"),
  );
}

if (import.meta.main) {
  const out = process.argv[2];
  if (!out) throw new Error("usage: build.ts <out>");
  await buildHarness(out);
}
