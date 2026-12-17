/**
 * Finishes the npm package `paidia` (docs/plan.md D35, D82, D135) in a
 * directory whose `dist/` holds the framework's modules (`npm-dist.ts`) with their
 * declarations, and whose `cdn/element/` holds the built elements
 * (`packages/element/build.ts`): writes its package.json (the exports are
 * `npm-exports.ts`), and copies the style sheets, the catalogues, the licence texts and
 * a README.
 *
 *   node packages/build/npm.ts <package-dir>
 *
 * The package is JavaScript with types; the Svelte components are source, which the site's
 * Svelte build compiles, and the Angular components are partially compiled (Angular's library
 * format; the site's build links them). Packages a
 * page must hold once (CodeMirror, Lezer) are
 * peer dependencies, and a framework's own packages optional ones; the rest are dependencies, with `@paidia/protocol`
 * and `/worker`, which the package imports by name.
 * Versions are this repository's, as ranges.
 */
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  licenses,
  names,
  protocolRange,
  readRepo,
  rewriteTree,
  root,
  writeLicences,
} from "./npm-common.ts";
import { EXPORTS } from "./npm-exports.ts";
import { SIDE_EFFECTS } from "../element/side-effects.ts";
import { minifyCss } from "../element/sheets.ts";
import { type Catalogue, checkCatalogue } from "../data/messages.ts";

const [dir] = process.argv.slice(2);
if (!dir) {
  console.error("usage: npm.ts <package-dir>");
  process.exit(2);
}
const dist = join(dir, "dist");
const packages = join(root, "packages");
const repo = await readRepo();

// The framework and the protocol layer's code that the element's chunks bundle
// (MIT OR Apache-2.0, docs/plan.md D73); `packages/remote` (AGPL) is not in it.
const license = licenses.main.expression;

const shared = (name: string) => name.startsWith("@codemirror/") || name.startsWith("@lezer/");
const range = (version: string) => `^${version}`;
const pick = (keep: (name: string) => boolean) =>
  Object.fromEntries(
    Object.entries(repo.dependencies)
      .filter(([name]) => keep(name))
      .map(([name, version]) => [name, range(version)]),
  );

// The frameworks a wrapper is for: peers that a site using none need not install.
const frameworks = {
  // A function component takes `ref` as a prop (19).
  react: ">=19",
  // `itemView` and `controlView` draw through `createPortal` and `createRoot` (D124).
  "react-dom": ">=19",
  preact: ">=11",
  vue: ">=3.5",
  svelte: ">=5",
  // `afterRenderEffect` (19), signal `input()`, `model()` and `output()` (17.1 to 17.3) and the
  // components' `ɵɵngDeclare*` minimum (17.1.0): the floor is 19 (D127).
  "@angular/core": ">=19",
  // Only for `[formField]` of a signal form (21.1: `FormValueControl` is a type-only import).
  "@angular/forms": ">=21.1",
  "@preact/signals-core": ">=1.9",
  // The Solid wrapper (`paidia/solid`) is Solid 2: the core and its web renderer.
  "solid-js": ">=2",
  "@solidjs/web": ">=2",
};

const manifest = {
  name: names.main,
  version: repo.paidia.version,
  description: repo.description,
  keywords: repo.keywords,
  license,
  repository: repo.repository,
  type: "module",
  engines: { node: ">=22.12" },
  customElements: "./dist/element/custom-elements.json",
  sideEffects: SIDE_EFFECTS,
  bin: { paidia: "./dist/build/cli.js" },
  exports: EXPORTS,
  peerDependencies: {
    ...pick(shared),
    ...frameworks,
    // The Markdown and Vite entries take their host's objects structurally; the host is the site's.
    astro: ">=5",
    // The plugin uses `core.ruler.push`, `renderer.rules.fence` and `utils.unescapeAll`, the same
    // from 13 to 15.
    "markdown-it": ">=13",
    vite: ">=5",
  },
  peerDependenciesMeta: Object.fromEntries(
    [...Object.keys(frameworks), "astro", "markdown-it", "vite"].map((name) => [
      name,
      { optional: true },
    ]),
  ),
  dependencies: {
    [names.protocol]: protocolRange(repo),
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
// The theme presets (packages/themes/generate.ts): `themes/<name>.css` and `themes/all.css`.
await mkdir(join(dir, "themes"), { recursive: true });
for (const file of await readdir(join(packages, "themes", "css")))
  await copyFile(join(packages, "themes", "css", file), join(dir, "themes", file));
// What no compiler writes: the editors' data, the JSX and template types of the bare elements
// (D87), the Svelte components with the declaration of each (D89) and the Astro component, which
// are source that the site compiles.
await mkdir(join(dist, "element", "generated"), { recursive: true });
await mkdir(join(dist, "adapters", "svelte", "generated"), { recursive: true });
const svelte = await readdir(join(packages, "adapters", "svelte", "generated"));
for (const file of [
  "element/custom-elements.json",
  "element/html-custom-data.json",
  "element/web-types.json",
  "element/generated/solid.d.ts",
  "element/generated/vue.d.ts",
  "element/generated/svelte.d.ts",
  ...svelte
    .filter((name) => /\.svelte(?:\.d\.ts)?$/.test(name))
    .map((name) => `adapters/svelte/generated/${name}`),
  "astro/Playground.astro",
])
  await copyFile(join(packages, file), join(dist, file));
// Message catalogues, `paidia/locales/<tag>` (D81, D103): English, as the one to copy, and
// each reviewed catalogue, all in locales/<tag>.json (not the notes file). A bundler imports
// one and passes it to `registerLocale`.
await mkdir(join(dir, "locales"), { recursive: true });
const catalogues: Record<string, unknown> = {};
for (const name of await readdir(join(root, "locales")))
  if (name.endsWith(".json") && !name.endsWith(".notes.json"))
    catalogues[name.slice(0, -5)] = JSON.parse(await readFile(join(root, "locales", name), "utf8"));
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
  await writeFile(
    join(dir, "locales", `${tag}.d.ts`),
    'import type { Catalogue } from "../dist/data/messages.js";\ndeclare const catalogue: Catalogue;\nexport default catalogue;\n',
  );
}
await copyFile(join(root, "LICENSE-MIT"), join(dir, "LICENSE-MIT"));
await copyFile(join(root, "LICENSE-APACHE"), join(dir, "LICENSE-APACHE"));
await writeLicences(dir, "main");
await writeFile(
  join(dir, "README.md"),
  `# paidia

The framework of in-browser code playgrounds, for a site's own build. Exports:
\`paidia\` and \`/core\` (the framework-free model), \`/data\` (pure data, no DOM: the fence notation, output snapshots, items as Markdown and HTML, the message catalogue and its checks), \`/i18n\` and
\`/locales/<language>\` (message catalogues), \`/themes/<name>.css\` (theme presets), \`/element\` and
\`/element/define\`, \`/loader\` (\`defineFrom()\`: the elements from a CDN, every file checked by hash), \`/embed\` (the one script for a page with no build), \`/static.css\` (the static view's sheet), \`/highlight\`, \`/items\`, \`/controls\` (what the toolbar's buttons show and do, as data), \`/astro\` (the Astro integration) and \`/astro/Playground.astro\`, \`/static\` (a playground as HTML, no DOM), \`/remark\`, \`/rehype\`, \`/markdown-it\` and \`/vite\` (the Markdown plugins and the Vite plugin), \`/headers\` (headers as data), \`/serve\` (a built
directory's server), \`/build\` (the build and the site verifier), \`/precompute\` (outputs
computed at build time), \`/exercises\`, \`/conformance\` (what a language's own checks use to
drive its workers under Node.js, with the \`Launcher\` type), \`/testing\` (under Node also an engine with
an injected launcher and a reader token for tests), \`/react\`, \`/react/server\`, \`/preact\`, \`/preact/signals\`, \`/vue\`, \`/svelte\` (components as
source), \`/solid\` and \`/angular\` (components, partially compiled) (the wrappers, each with
hooks, composables, runes or signals over the model; the framework is an optional peer), \`/types/solid\`, \`/types/vue\` and \`/types/svelte\` (types of the bare
elements), and \`/custom-elements.json\`, \`/html-custom-data.json\` and \`/web-types.json\` (editor data).
The protocol layer and the worker library are the packages \`@paidia/protocol\` and
\`@paidia/worker\`; \`@paidia/data\` is \`paidia/data\` by itself, for a program that needs no more. The package holds the framework twice. \`dist/\` is
for a bundler: one file for each source, not minified; the exports of the model, the elements, the wrappers and the tools point into it. \`cdn/\` is for a page that loads the files as they are, from
its own site or a CDN: \`cdn/element/\` (the built elements) with \`chunks.json\`, the hash of each
file, \`cdn/embed.js\` and \`cdn/frames/\` (the frame documents); \`paidia/cdn/*\` names them. A page uses one of the two. The \`paidia\` command
(\`check\`, \`exercises\`, \`precompute\`, \`compose\`, \`headers\`, \`frames\`, \`verify\`, \`serve\`, \`theme\`) is its bin.
Built from https://github.com/paidia-dev/paidia: how to use it is in its docs/sites.md,
and this package's exports and its install in docs/frameworks.md.

## Licence

MIT OR Apache-2.0, at your option (\`LICENSE-MIT\`, \`LICENSE-APACHE\`; the texts are also in
\`LICENSES/\`). \`@paidia/protocol\`, \`@paidia/data\` and \`@paidia/worker\` are the same.
`,
);
