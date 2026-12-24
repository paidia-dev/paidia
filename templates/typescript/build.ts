// SPDX-License-Identifier: 0BSD
/**
 * Bundles the server into one classic worker script, `<out>/server.js`
 * (Chromium starts no module worker from the sandbox frame's blob: URL),
 * and copies the grammar, the examples and source.json beside it.
 *
 *   node build.ts <out>
 */
import { cp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { build } from "vite";

const [out] = process.argv.slice(2);
if (!out) {
  console.error("usage: build.ts <out>");
  process.exit(2);
}
const here = import.meta.dirname;
await mkdir(out, { recursive: true });
await build({
  configFile: false,
  logLevel: "warn",
  // Module paths in the bundle stay under node_modules, also where that links elsewhere (Nix, pnpm).
  resolve: { preserveSymlinks: true },
  build: {
    outDir: out,
    emptyOutDir: false,
    minify: true,
    target: "es2022",
    lib: {
      entry: join(here, "src", "server.ts"),
      formats: ["iife"],
      name: "lambdaServer",
      fileName: () => "server.js",
    },
  },
});
for (const file of ["lambda-template.tmLanguage.json", "source.json", "examples"]) {
  // The copy of an earlier build goes first: an example that was renamed since is not kept.
  await rm(join(out, file), { recursive: true, force: true });
  await cp(join(here, file), join(out, file), { recursive: true });
}
