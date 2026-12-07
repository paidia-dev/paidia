/**
 * Builds the theme builder page (docs/plan.md D83) into a directory: `index.html`,
 * `builder.js`, `builder.css` and a copy of `playground.css`, which the preview shows.
 * Everything is a file the page names (`script src`, `link href`): no inline script, no
 * `<style>`, no `style` attribute, so a strict policy loads it.
 *
 *   node packages/themes/builder/build.ts <out>
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "vite";
import { minifyCss } from "../../element/sheets.ts";

const here = import.meta.dirname;

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Paidia theme builder</title>
<link rel="stylesheet" href="playground.css">
<link rel="stylesheet" href="builder.css">
<script type="module" src="builder.js"></script>
</head>
<body>
<main>
<h1>Theme builder</h1>
<section aria-labelledby="edit">
<h2 id="edit">Edit</h2>
<div id="preset" role="group" aria-label="Preset" class="choices"></div>
<div id="scheme" role="group" aria-label="Preview scheme" class="choices"></div>
<div id="controls"></div>
<p id="errors" role="alert"></p>
</section>
<section aria-labelledby="see">
<h2 id="see">Preview</h2>
<div id="preview" class="pg"></div>
<h2>Contrast</h2>
<p id="report" role="status"></p>
<h2>CSS</h2>
<textarea id="css" readonly aria-label="The theme's CSS"></textarea>
<p><button id="copy" type="button">Copy the CSS</button></p>
</section>
</main>
</body>
</html>
`;

export async function buildThemeBuilder(out: string): Promise<void> {
  await mkdir(out, { recursive: true });
  await build({
    configFile: false,
    logLevel: "warn",
    resolve: { preserveSymlinks: true },
    build: {
      outDir: out,
      emptyOutDir: false,
      minify: process.env["PG_NOMINIFY"] === undefined,
      cssMinify: "esbuild",
      target: "es2022",
      lib: { entry: join(here, "builder.ts"), formats: ["es"], fileName: () => "builder.js" },
    },
  });
  for (const [from, to] of [
    [join(here, "builder.css"), "builder.css"],
    [join(here, "..", "..", "view", "playground.css"), "playground.css"],
  ] as const)
    await writeFile(join(out, to), await minifyCss(await readFile(from, "utf8")));
  await writeFile(join(out, "index.html"), PAGE);
}

if (import.meta.main) {
  const out = process.argv[2];
  if (!out) throw new Error("usage: build.ts <out>");
  await buildThemeBuilder(out);
}
