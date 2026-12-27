// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A build plugin that ships the script of the worker that unpacks files (`kernel/brotli/unpacker.ts`, docs/plan.md
 * D19) as a finished text, minified, in the elements and in the npm package's `dist/`. In the source it is a function
 * put into text at run time. A site's bundler would compile that function first, and one that puts a helper of its own
 * outside it (as Angular's build does for `async` with zone.js) would leave a script that names what is not there.
 */
import { join } from "node:path";
import { build, transform } from "esbuild";
import type { Plugin } from "vite";
import { UNPACKER_MODULE } from "./notices.ts";

export const scriptText: Plugin = {
  name: "paidia-script-text",
  enforce: "pre",
  async load(id) {
    if (id !== join(import.meta.dirname, "..", UNPACKER_MODULE)) return null;
    // Run here, once, for the text that it exports.
    const { outputFiles } = await build({
      entryPoints: [id],
      bundle: true,
      write: false,
      format: "iife",
      globalName: "made",
    });
    const text = new Function(`${outputFiles[0]?.text}\nreturn made.UNPACKER;`)() as string;
    const { code } = await transform(text, { minify: true });
    return { code: `export const UNPACKER = ${JSON.stringify(code)};\n`, map: null };
  },
};
