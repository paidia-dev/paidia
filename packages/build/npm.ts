/**
 * Finishes the npm package `@paidia/core` (docs/plan.md D35, D82, D135, D148) in a directory
 * whose `dist/` holds the framework's modules (`npm-dist.ts`) with their declarations, once
 * `npm-framework.ts` has moved the framework packages' directories out, and whose `cdn/element/`
 * and `cdn/mapped/` hold the built elements (`packages/element/build.ts`, `npm-mapped.ts`): writes its package.json (the exports are
 * `npm-exports.ts`, with each catalogue and theme preset named), and copies the style sheets, the
 * catalogues, the licence texts and a README.
 *
 *   node packages/build/npm.ts <package-dir>
 *
 * The package is JavaScript with types. Packages a page must hold once (CodeMirror, Lezer) are
 * peer dependencies; the hosts of the Markdown and Vite plugins (`markdown-it`, `vite`) optional
 * ones; no framework is a peer, not even an optional one (the framework packages are). The rest
 * are dependencies, with `@paidia/protocol` and `/worker`, which the package imports by name.
 * Versions are this repository's, as ranges.
 */
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Catalogue, checkCatalogue } from "../data/messages.ts";
import type { Notice } from "../element/notices.ts";
import { minifyCss } from "../element/sheets.ts";
import { SIDE_EFFECTS } from "../element/side-effects.ts";
import { COMMANDS } from "./cli.ts";
import {
  BUNDLING,
  bundledLicences,
  document,
  licenses,
  names,
  noticesFile,
  pinTree,
  exactRange,
  protocolRange,
  publishing,
  readRepo,
  rewriteTree,
  root,
  row,
  tagOf,
  versionOf,
  writeLicences,
} from "./npm-common.ts";
import { coreExports } from "./npm-exports.ts";

const [dir] = process.argv.slice(2);
if (!dir) {
  console.error("usage: npm.ts <package-dir>");
  process.exit(2);
}
const dist = join(dir, "dist");
const packages = join(root, "packages");
const repo = await readRepo();

const shared = (name: string) => name.startsWith("@codemirror/") || name.startsWith("@lezer/");
const range = (version: string) => `^${version}`;
const pick = (keep: (name: string) => boolean) =>
  Object.fromEntries(
    Object.entries(repo.dependencies)
      .filter(([name]) => keep(name))
      .map(([name, version]) => [name, range(version)]),
  );

// Message catalogues, `@paidia/core/locales/<tag>` (D81, D103): English, as the one to copy, and
// each reviewed catalogue, all in locales/<tag>.json (not the notes file). A bundler imports one
// and passes it to `registerLocale`; `paidia site` writes the JSON files into a directory.
const catalogues: Record<string, unknown> = {};
for (const name of await readdir(join(root, "locales")))
  if (name.endsWith(".json") && !name.endsWith(".notes.json"))
    catalogues[name.slice(0, -5)] = JSON.parse(await readFile(join(root, "locales", name), "utf8"));
// The theme presets (packages/themes/generate.ts): `themes/<name>.css` and `themes/all.css`.
const themes = (await readdir(join(packages, "themes", "css"))).filter((f) => f.endsWith(".css"));

const optional = ["markdown-it", "vite"];
const manifest = {
  name: names.core,
  version: versionOf(repo, "core"),
  description: row("core").description,
  keywords: repo.keywords,
  license: licenses.core.expression,
  ...publishing("core"),
  type: "module",
  engines: { node: ">=22.18" },
  customElements: "./dist/element/custom-elements.json",
  sideEffects: SIDE_EFFECTS,
  // One command, so that `npx @paidia/core <command>` runs it.
  bin: { paidia: "./dist/build/cli.js" },
  exports: coreExports(Object.keys(catalogues), themes),
  peerDependencies: {
    ...pick(shared),
    // The plugin uses `core.ruler.push`, `renderer.rules.fence` and `utils.unescapeAll`, the same
    // from 13 to 15.
    "markdown-it": ">=13",
    // The Markdown and Vite entries take their host's objects structurally; the host is the site's.
    // From 6 a plugin's hook knows its environment (a build's part for browsers, or a server's).
    vite: ">=6",
  },
  peerDependenciesMeta: Object.fromEntries(optional.map((name) => [name, { optional: true }])),
  dependencies: {
    // The core imports `@paidia/protocol/internal`, outside the semver guarantee (D150).
    [names.protocol]: exactRange(repo, "protocol"),
    [names.worker]: protocolRange(repo),
    ...pick((name) => !shared(name)),
  },
};

// The compiler wrote declarations of the protocol and the worker library too; the scoped packages
// hold them, and the others import those by name.
await rm(join(dist, "protocol"), { recursive: true, force: true });
await rm(join(dist, "worker"), { recursive: true, force: true });
await rewriteTree(dist);

await writeFile(join(dir, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
await writeFile(
  join(dist, "element", "static.css"),
  await minifyCss(await readFile(join(packages, "element", "static.css"), "utf8")),
);
await mkdir(join(dir, "themes"), { recursive: true });
for (const file of themes)
  await copyFile(join(packages, "themes", "css", file), join(dir, "themes", file));
// What no compiler writes: the editors' data (D87).
for (const file of [
  "element/custom-elements.json",
  "element/html-custom-data.json",
  "element/web-types.json",
])
  await copyFile(join(packages, file), join(dist, file));
await mkdir(join(dir, "locales"), { recursive: true });
const notes = JSON.parse(await readFile(join(root, "locales", "en.notes.json"), "utf8")) as Record<
  string,
  { max: number }
>;
const maxLength = Object.fromEntries(Object.entries(notes).map(([key, n]) => [key, n.max]));
for (const [tag, catalogue] of Object.entries(catalogues)) {
  const problems = checkCatalogue(catalogue as Catalogue, { maxLength });
  if (problems.length > 0) throw new Error(`locales/${tag}: ${problems.join("; ")}`);
  await writeFile(
    join(dir, "locales", `${tag}.js`),
    `export default ${JSON.stringify(catalogue, null, 2)};\n`,
  );
  await writeFile(join(dir, "locales", `${tag}.json`), `${JSON.stringify(catalogue, null, 2)}\n`);
  await writeFile(
    join(dir, "locales", `${tag}.d.ts`),
    'import type { Catalogue } from "../dist/data/messages.js";\ndeclare const catalogue: Catalogue;\nexport default catalogue;\n',
  );
}
await copyFile(join(root, "LICENSE-MIT"), join(dir, "LICENSE-MIT"));
await copyFile(join(root, "LICENSE-APACHE"), join(dir, "LICENSE-APACHE"));
// The scripts of `cdn/element/` and `cdn/chunks/` (and their copies in `cdn/mapped/`) and of `dist/build/`
// hold third-party code, each under its own licence (D150): the build wrote which package is in which
// file (`element/notices.ts`).
const bundled = await Promise.all(
  BUNDLING.map(async (folder) => ({
    folder,
    notices: JSON.parse(await readFile(noticesFile(dir, folder, "json"), "utf8")) as Notice[],
  })),
);
await writeLicences(dir, "core", [
  // As the repository's own `REUSE.toml` says of the presets' sheets, whose notices name each author.
  {
    path: ["themes/**"],
    license: `(${licenses.core.expression}) AND MIT AND Apache-2.0`,
    holder:
      "2026 The Paidia contributors, and the authors of the Solarized, Nord, Dracula, gruvbox, Catppuccin, Tokyo Night and One colour schemes",
  },
  ...bundled.flatMap(({ folder, notices }) => bundledLicences(folder, notices)),
]);
// A licence that no file of the repository is under has its text from the package that is bundled.
for (const { identifier, text } of bundled.flatMap(({ notices }) => notices))
  if (!licenses.core.texts.includes(identifier))
    await writeFile(join(dir, "LICENSES", `${identifier}.txt`), `${text.trim()}\n`);

const tags = Object.keys(catalogues).sort();
await writeFile(
  join(dir, "README.md"),
  `# ${names.core}

In-browser code playgrounds for a site's own build: the custom elements, the framework-free model,
the controls, the static view, the highlighter, the themes, the Markdown plugins, the test helpers
and the build tools of [Paidia](https://github.com/paidia-dev/paidia).

## Install

    npm install ${names.core}

With a framework, also its package, which takes this one as a peer (one copy of the elements on a
page): \`${names.react}\`, \`${names.preact}\`, \`${names.vue}\`, \`${names.svelte}\`,
\`${names.solid}\`, \`${names.angular}\` or \`${names.astro}\`, as in
\`npm install ${names.core} ${names.react}\`. CodeMirror and Lezer are peers too (one copy for the
editor and a site's own extensions); npm installs them.

## Exports

- \`${names.core}\`: the framework-free model (\`createPlayground\`, \`configure\`, the features).
- \`/data\`: pure data, no DOM (the fence notation, output snapshots, items as Markdown and HTML,
  the message catalogue and its checks); the same names as \`${names.data}\`.
- \`/i18n\`, and \`/locales/<tag>\` for each catalogue (${tags.map((t) => `\`/locales/${t}\``).join(", ")}),
  to pass to \`registerLocale\`; \`paidia site\` writes each but English (\`locales/<tag>.json\`) into the
  directory it builds.
- \`/element\` (the classes, \`configure\`, \`upgrade()\`) and \`/element/define\` (the elements defined).
- \`/highlight\`, \`/items\` (items checked and printed, no DOM), \`/controls\` (the toolbar's
  buttons as data), \`/shared\` (\`bindShared()\`: the code and the outputs in a Yjs document that
  several people edit).
- \`/loader\` (\`defineFrom()\`: the elements from a CDN, every file checked by hash) and \`/embed\`
  (the one script for a page with no build); \`/embed-frame\` (\`embedFrame()\`: a playground in a
  frame of the site that serves a built directory, for a page that does not run the elements).
- \`/static.css\` (the static view's sheet) and \`/themes/<name>.css\` for each preset
  (${themes.map((t) => `\`/themes/${t}\``).join(", ")}).
- \`/static\` (a playground as HTML, no DOM), \`/remark\`, \`/rehype\`, \`/markdown-it\` and \`/vite\`
  (the Markdown plugins and the Vite plugin).
- \`/headers\` (headers as data), \`/serve\` (a built directory's server), \`/build\` (the build of a
  playgrounds directory and of a site's pages, and the site verifier), \`/exercises\`,
  \`/conformance\` (what a language's own checks use to drive its workers under Node.js).
- \`/testing\` (a test server and a handle on a playground, for browser tests) and
  \`/testing/node\` (under Node alone: an engine with an injected launcher and a reader token).
- \`/custom-elements.json\`, \`/html-custom-data.json\` and \`/web-types.json\` (editor data).

The package holds the framework twice. \`dist/\` is for a bundler: one file for each source, not
minified; every export but \`/embed\` points into it. \`cdn/\` is for a page that loads the files
as they are, by their URL: \`cdn/element/\` and \`cdn/chunks/\` (the built elements, for a page on
the site that serves both), \`cdn/mapped/\` (the same files for the loader, which a page on another
origin reaches through its import map), each with \`chunks.json\`, the hash of each file, \`cdn/embed.js\`,
\`cdn/frames/\` (the frame documents), the framed embed's client and page script,
\`cdn/embed-frame.js\` and \`cdn/embed-page.js\`, and \`cdn/pack.js\`, which \`paidia pack\` writes into a pack. \`cdn/licenses.md\`, \`cdn/LICENSE-MIT.txt\` and
\`cdn/LICENSE-APACHE.txt\` are the licences of what it holds: a copy of it keeps them.
A page uses one of the two.

The protocol layer and the worker library are \`${names.protocol}\` and \`${names.worker}\`. How to
use the package is in [sites.md](${document("sites.md")}), its exports and install in
[frameworks.md](${document("frameworks.md")}).

## The command

\`paidia\` is its bin; \`paidia <command> --help\` describes one, as does [cli.md](${document("cli.md")}).

${COMMANDS.map((c) => `- \`paidia ${c.name}\`: ${c.summary}`).join("\n")}

## Licence

MIT OR Apache-2.0, at your option (\`LICENSE-MIT\`, \`LICENSE-APACHE\`; the texts are also in
\`LICENSES/\`).
`,
);
await pinTree(dir, tagOf(repo, "core"));
