/**
 * Builds the e2e harness page (`index.html`, `harness.js`) into a directory:
 * the script of `harness.ts`, bundled into one file so that the sandbox tests
 * can name every request the page makes. `tests/prepare.ts` calls it, and
 * `packages.test-harness` (modules/test-harness.nix) offers the result to a
 * language repository whose specs drive `window.harness`. `buildShared()` builds
 * the page of `tests/shared.spec.ts` the same way, for this repository alone.
 *
 *   node tests/pages/build.ts <out>
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "vite";
import { noNodeEntry } from "../../packages/element/no-node-entry.ts";

/** Bundles the page script `entry` of this directory into the one file `<out>/<file>`. */
async function bundle(out: string, entry: string, file: string): Promise<void> {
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
        entry: join(import.meta.dirname, entry),
        formats: ["es"],
        fileName: () => file,
      },
      // One file, so that the sandbox tests can name every request the page makes.
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  });
}

/** A page with a heading whose only script is `script`. */
const page = (title: string, script: string): string =>
  [
    "<!doctype html>",
    '<html lang="en">',
    `<head><meta charset="utf-8"><title>${title}</title>`,
    `<script type="module" src="/${script}"></script></head>`,
    `<body><main><h1>${title}</h1></main></body>`,
    "</html>",
    "",
  ].join("\n");

export async function buildHarness(out: string): Promise<void> {
  await bundle(out, "harness.ts", "harness.js");
  await writeFile(join(out, "index.html"), page("Playgrounds e2e harness", "harness.js"));
}

/** The page of `tests/shared.spec.ts` (D192): `shared.html` and its script. */
export async function buildShared(out: string): Promise<void> {
  await bundle(out, "shared.ts", "shared.js");
  await writeFile(join(out, "shared.html"), page("A shared text", "shared.js"));
}

if (import.meta.main) {
  const out = process.argv[2];
  if (!out) throw new Error("usage: build.ts <out>");
  await buildHarness(out);
}
