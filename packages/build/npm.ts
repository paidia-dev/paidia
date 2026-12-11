/**
 * Finishes the npm package `paidia` (docs/plan.md D35, D82) in a
 * directory that `tsc -p tsconfig.npm.json` filled with the compiled framework
 * and that `packages/element/build.ts` filled with the elements (`cdn/element/`):
 * writes its package.json, and copies the stylesheet, the licence texts and a
 * README.
 *
 *   node packages/build/npm.ts <dir>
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
  walk,
  writeLicences,
} from "./npm-common.ts";
import { SIDE_EFFECTS } from "../element/side-effects.ts";
import { minifyCss } from "../element/sheets.ts";
import { type Catalogue, checkCatalogue } from "../data/messages.ts";

const [dir] = process.argv.slice(2);
if (!dir) {
  console.error("usage: npm.ts <dir>");
  process.exit(2);
}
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

// The element's built files are one physical copy, `cdn/element/` (D82): the
// exports point into it and a CDN serves it from the same path. Its types sit
// beside it, in `element/`.
const element = (types: string, js: string) => ({
  types: `./element/${types}.d.ts`,
  default: `./cdn/element/${js}.js`,
});

// The exports. A package that lands later adds one line here (D82).
const exports = {
  ".": "./core/index.js",
  "./core": "./core/index.js",
  "./data": "./data/index.js",
  "./i18n": "./core/i18n.js",
  "./locales/*": { types: "./locales/*.d.ts", default: "./locales/*.js" },
  "./element": element("index", "index"),
  "./element/define": element("define", "define"),
  "./highlight": element("highlight-build", "highlight-build"),
  "./items": element("items-api", "items"),
  "./controls": element("controls", "controls"),
  "./loader": element("loader", "loader"),
  "./embed": "./cdn/embed.js",
  "./static.css": "./element/static.css",
  "./themes/*.css": "./themes/*.css",
  "./headers": "./headers/index.js",
  "./serve": "./serve/index.js",
  "./build": "./build/index.js",
  "./astro": "./astro/index.js",
  "./astro/Playground.astro": "./astro/Playground.astro",
  "./static": "./static/index.js",
  "./remark": "./markdown/remark.js",
  "./rehype": "./markdown/rehype.js",
  "./markdown-it": "./markdown/markdown-it.js",
  "./vite": "./markdown/vite.js",
  "./precompute": "./build/precompute.js",
  "./exercises": "./conformance/exercises.js",
  "./conformance": "./conformance/index.js",
  // The kernel's Node entry (an engine with an injected launcher, the reader token) only under
  // Node (D111): a browser build of `paidia/testing` never resolves it.
  "./testing": { node: "./testing/node.js", default: "./testing/index.js" },
  "./custom-elements.json": "./element/custom-elements.json",
  "./html-custom-data.json": "./element/html-custom-data.json",
  "./web-types.json": "./element/web-types.json",
  // The wrappers (D87): a framework is an optional peer. `./react/server` is the same file
  // for a server component, under the condition React's bundlers set for one.
  "./react": { types: "./adapters/react/index.d.ts", default: "./adapters/react/index.js" },
  "./react/server": {
    types: "./adapters/react/server.d.ts",
    "react-server": "./adapters/react/server.js",
    default: "./adapters/react/server.js",
  },
  "./preact": { types: "./adapters/preact/index.d.ts", default: "./adapters/preact/index.js" },
  "./preact/signals": {
    types: "./adapters/preact/signals.d.ts",
    default: "./adapters/preact/signals.js",
  },
  "./vue": { types: "./adapters/vue/index.d.ts", default: "./adapters/vue/index.js" },
  // Svelte libraries ship components as source: the site's build compiles them.
  "./svelte": {
    types: "./adapters/svelte/index.d.ts",
    svelte: "./adapters/svelte/index.js",
    default: "./adapters/svelte/index.js",
  },
  // Solid 2 components, plain JavaScript (written with `Dynamic`, no JSX) (D127).
  "./solid": { types: "./adapters/solid/index.d.ts", default: "./adapters/solid/index.js" },
  // Partially compiled by ngc (D127): the site's Angular build links it.
  "./angular": { types: "./adapters/angular/index.d.ts", default: "./adapters/angular/index.js" },
  // JSX and template types of the bare elements, for a site that uses no wrapper.
  "./types/solid": { types: "./element/generated/solid.d.ts" },
  "./types/vue": { types: "./element/generated/vue.d.ts" },
  "./types/svelte": { types: "./element/generated/svelte.d.ts" },
};

// The frameworks a wrapper is for: peers that a site using none need not install.
const frameworks = {
  react: ">=18",
  // `itemView` and `controlView` draw through `createPortal` and `createRoot` (D124).
  "react-dom": ">=18",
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
  customElements: "./element/custom-elements.json",
  sideEffects: SIDE_EFFECTS,
  bin: { paidia: "./build/cli.js" },
  exports,
  peerDependencies: {
    ...pick(shared),
    ...frameworks,
    // The Markdown and Vite entries take their host's objects structurally; the host is the site's.
    astro: ">=5",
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

// `protocol/` and `worker/` were compiled with the rest to type-check it; the
// scoped packages hold them, and the compiled files import those by name.
await rm(join(dir, "protocol"), { recursive: true, force: true });
await rm(join(dir, "worker"), { recursive: true, force: true });
await rewriteTree(dir, (path) => path === join(dir, "cdn"));
// The compiler also wrote the element's sources that it followed from the wrappers' import of
// `paidia/element/define`: only their declarations belong in `element/` (the built
// copy is `cdn/element/`, D82). Three stay as JavaScript: `build/module-report.js` imports them
// (the module table and the size measure over a built `cdn/element/`, D124).
const buildTools = ["modules.js", "sizes.js", "chunks.js"].map((f) => join(dir, "element", f));
for await (const file of walk(join(dir, "element")))
  if (/\.jsx?$/.test(file) && !buildTools.includes(file)) await rm(file);

await writeFile(join(dir, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
await writeFile(
  join(dir, "element", "static.css"),
  await minifyCss(await readFile(join(root, "packages", "element", "static.css"), "utf8")),
);
// The theme presets (packages/themes/generate.ts): `themes/<name>.css` and `themes/all.css`.
await mkdir(join(dir, "themes"), { recursive: true });
for (const file of await readdir(join(root, "packages", "themes", "css")))
  await copyFile(join(root, "packages", "themes", "css", file), join(dir, "themes", file));
await copyFile(
  join(root, "packages", "element", "custom-elements.json"),
  join(dir, "element", "custom-elements.json"),
);
// The editors' data, and the JSX and template types of the bare elements (D87).
for (const file of ["html-custom-data.json", "web-types.json"])
  await copyFile(join(root, "packages", "element", file), join(dir, "element", file));
await mkdir(join(dir, "element", "generated"), { recursive: true });
for (const file of ["solid.d.ts", "vue.d.ts", "svelte.d.ts"])
  await copyFile(
    join(root, "packages", "element", "generated", file),
    join(dir, "element", "generated", file),
  );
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
    'import type { Catalogue } from "../data/messages.js";\ndeclare const catalogue: Catalogue;\nexport default catalogue;\n',
  );
}
// The Svelte components are source too (D89), with the declaration of each.
await mkdir(join(dir, "adapters", "svelte", "generated"), { recursive: true });
for (const file of await readdir(join(root, "packages", "adapters", "svelte", "generated")))
  if (file.endsWith(".svelte") || file.endsWith(".svelte.d.ts"))
    await copyFile(
      join(root, "packages", "adapters", "svelte", "generated", file),
      join(dir, "adapters", "svelte", "generated", file),
    );
// The Astro component is source: Astro compiles it in the site.
await copyFile(
  join(root, "packages", "astro", "Playground.astro"),
  join(dir, "astro", "Playground.astro"),
);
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
\`@paidia/worker\`; \`@paidia/data\` is \`paidia/data\` by itself, for a program that needs no more. The elements' built files are one copy, in \`cdn/element/\`
(the exports point into it; a CDN serves it from there), with \`chunks.json\`, the hash of each
file; \`cdn/embed.js\` and \`cdn/frames/\` (the frame documents) sit beside it. The \`paidia\` command
(\`check\`, \`exercises\`, \`precompute\`, \`compose\`, \`headers\`, \`frames\`, \`verify\`, \`serve\`, \`theme\`) is its bin.
Built from https://github.com/paidia-dev/paidia, whose README says how to use it
("In an npm build").

## Licence

MIT OR Apache-2.0, at your option (\`LICENSE-MIT\`, \`LICENSE-APACHE\`; the texts are also in
\`LICENSES/\`). \`@paidia/protocol\`, \`@paidia/data\` and \`@paidia/worker\` are the same.
`,
);
