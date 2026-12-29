// Builds the site of a consuming project that uses the React, Preact, Vue, Svelte and Solid
// wrappers (docs/plan.md D87, D89, D127): Vite bundles the client of each page, Node renders each
// page on the server (the way a framework's server rendering would) into its HTML, and the
// built playgrounds directory is copied in at /paidia/. The Vue and Svelte pages are
// single-file components, which Vite's server build compiles for the render.
//
//   PLAYGROUNDS_DIR=<built directory> node build.ts <out>
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { brotliCompressSync } from "node:zlib";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { h } from "preact";
import { render } from "preact-render-to-string";
import { generateHydrationScript, renderToString as renderSolid } from "@solidjs/web";
import { createHash } from "node:crypto";
import vue from "@vitejs/plugin-vue";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import paidia from "@paidia/core/vite";
import { build } from "vite";
import { type Catalogue, checkCatalogue } from "@paidia/core/data";
import en from "@paidia/core/locales/en";
import { App as PreactApp } from "./src/preact/App.ts";
import { App as SolidApp } from "./src/solid/App.ts";
import { App as ReactApp } from "./src/react/App.ts";
import { App as PreactViewsApp } from "./src/preact/ViewsApp.ts";
import { App as SolidViewsApp } from "./src/solid/ViewsApp.ts";
import { App as ReactViewsApp } from "./src/react/ViewsApp.ts";

// The pure data and a catalogue's declared type resolve in a site's type check and in Node (D132).
const catalogue: Catalogue = en;
const problems = checkCatalogue(catalogue);
if (problems.length > 0) throw new Error(`@paidia/core/locales/en: ${problems.join("; ")}`);

const [out] = process.argv.slice(2);
const playgrounds = process.env["PLAYGROUNDS_DIR"];
if (!out || !playgrounds) {
  console.error("usage: PLAYGROUNDS_DIR=<dir> build.ts <out>");
  process.exit(2);
}

/**
 * What each built chunk is made of, for the size configuration (tests/configurations.spec.ts):
 * the share of its code that comes from Paidia's packages (`@paidia/core`, the protocol and worker
 * layers, the framework packages), from a framework package in particular. Merged across the builds into `sizes.json`.
 */
const origin = /[/\\](paidia-npm[^/\\]*|\.paidia[^/\\]*|node_modules[/\\]@paidia)[/\\]/;
const wrapperOf = /[/\\](?:@paidia[/\\]|\.paidia-)(react|preact|vue|svelte|solid)[/\\]/;
const shares = () => ({
  name: "paidia-shares",
  async generateBundle(
    _: unknown,
    bundle: Record<string, { type: string; modules?: Record<string, { renderedLength: number }> }>,
  ) {
    const file = join(out ?? "", "sizes.json");
    const found: Record<string, { total: number; paidia: number; wrapper: number }> =
      await readFile(file, "utf8").then(JSON.parse, () => ({}));
    for (const [name, chunk] of Object.entries(bundle)) {
      if (chunk.type !== "chunk" || !chunk.modules) continue;
      const entry = { total: 0, paidia: 0, wrapper: 0 };
      for (const [id, m] of Object.entries(chunk.modules)) {
        entry.total += m.renderedLength;
        if (origin.test(id)) entry.paidia += m.renderedLength;
        if (origin.test(id) && wrapperOf.test(id)) entry.wrapper += m.renderedLength;
      }
      found[name.split("/").pop() ?? name] = entry;
    }
    await mkdir(out ?? "", { recursive: true });
    await writeFile(file, JSON.stringify(found));
  },
});

const output = { entryFileNames: "assets/[name].js", chunkFileNames: "assets/[name]-[hash].js" };

// Vite reads NODE_ENV once it is set, so each build sets its own.
process.env["NODE_ENV"] = "production";
await build({
  configFile: false,
  logLevel: "warn",
  plugins: [shares()],
  build: {
    outDir: out,
    emptyOutDir: true,
    target: "es2022",
    rolldownOptions: {
      input: {
        "react-client": join(import.meta.dirname, "src/react/client.ts"),
        "preact-client": join(import.meta.dirname, "src/preact/client.ts"),
      },
      output,
    },
  },
});
// Development builds of Vue, Svelte and Solid: each reports a hydration mismatch to the console
// there, and the page's test fails on any console warning.
process.env["NODE_ENV"] = "development";
await build({
  configFile: false,
  mode: "development",
  logLevel: "warn",
  plugins: [vue(), svelte({ compilerOptions: { dev: true } }), shares()],
  build: {
    outDir: out,
    emptyOutDir: false,
    target: "es2022",
    rolldownOptions: {
      input: {
        "vue-client": join(import.meta.dirname, "src/vue/client.ts"),
        "svelte-client": join(import.meta.dirname, "src/svelte/client.ts"),
        "solid-client": join(import.meta.dirname, "src/solid/client.ts"),
      },
      output,
    },
  },
});

// The pages that register a site's item view or control (D124, tests/ext.spec.ts) are built apart
// from the pages above, so that no chunk is shared between them: the size configuration measures
// the pages that register nothing as a bundler would build them alone.
process.env["NODE_ENV"] = "production";
await build({
  configFile: false,
  logLevel: "warn",
  plugins: [shares()],
  build: {
    outDir: out,
    emptyOutDir: false,
    target: "es2022",
    rolldownOptions: {
      input: {
        "ext-client": join(import.meta.dirname, "src/ext/client.ts"),
        "react-views-client": join(import.meta.dirname, "src/react/views-client.ts"),
        "preact-views-client": join(import.meta.dirname, "src/preact/views-client.ts"),
      },
      output,
    },
  },
});
// One kernel for a page (D135, tests/dist.spec.ts): each page's bundle by itself, as a site's is.
for (const name of ["client", "second", "wrapper"])
  await build({
    configFile: false,
    logLevel: "warn",
    plugins: [shares()],
    build: {
      outDir: out,
      emptyOutDir: false,
      target: "es2022",
      rolldownOptions: {
        input: { [`bundle-${name}`]: join(import.meta.dirname, `src/bundle/${name}.ts`) },
        output,
      },
    },
  });
process.env["NODE_ENV"] = "development";
await build({
  configFile: false,
  mode: "development",
  logLevel: "warn",
  plugins: [vue(), svelte({ compilerOptions: { dev: true } }), shares()],
  build: {
    outDir: out,
    emptyOutDir: false,
    target: "es2022",
    rolldownOptions: {
      input: {
        "vue-views-client": join(import.meta.dirname, "src/vue/views-client.ts"),
        "svelte-views-client": join(import.meta.dirname, "src/svelte/views-client.ts"),
        "solid-views-client": join(import.meta.dirname, "src/solid/views-client.ts"),
      },
      output,
    },
  },
});

// The page's own policy, as a meta element: what a page with playgrounds needs and no more.
const policy =
  "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:; base-uri 'none'; form-action 'none'";

/**
 * Solid's server rendering leaves its hydration runtime to the page, as an inline script; the
 * page's policy admits it by its hash, as every inline script is (never 'unsafe-inline').
 */
const hydration = generateHydrationScript();
const hydrationHash = createHash("sha256")
  .update(/<script[^>]*>([\s\S]*)<\/script>/.exec(hydration)?.[1] ?? "")
  .digest("base64");

/** What the third party's page adds: Trusted Types enforced, with the framework's two policies only (D122). */
const ENFORCED = "; require-trusted-types-for 'script'; trusted-types paidia paidia-loader";

/**
 * The static view's sheet, as docs/frameworks.md has a wrapper's page link it: on the `-views` pages,
 * whose heights tests/frameworks.spec.ts measures. The others are the size configuration's.
 */
const STATIC_SHEET = '<link rel="stylesheet" href="/paidia/element/static.css" />';

/** The script tag of a page that loads the built elements as they are. */
const SCRIPT_TAG = '<script type="module" src="/paidia/element/define.js"></script>';

const page = (
  title: string,
  body: string,
  client: string,
  enforced = "",
  head = "",
) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="${(client.startsWith("solid") ? policy.replace("script-src 'self'", `script-src 'self' 'sha256-${hydrationHash}'`) : policy) + enforced}" />
    <title>${title}</title>
    ${head}${client.startsWith("solid") ? hydration : ""}
  </head>
  <body>
    <div id="root">${body}</div>
    <script type="module" src="/assets/${client}.js"></script>
  </body>
</html>
`;

// The single-file components, compiled for the server by Vite's server build, as a framework's
// own build would; Node then loads the result and prints the pages.
// It sits beside the sources so that Node finds the site's node_modules for what it leaves external.
const ssr = join(import.meta.dirname, "dist-ssr");
process.env["NODE_ENV"] = "production";
await build({
  configFile: false,
  logLevel: "warn",
  plugins: [vue(), svelte()],
  build: { ssr: join(import.meta.dirname, "src/server.ts"), outDir: ssr, emptyOutDir: true },
});
const { renderVuePage, renderSveltePage, renderVueViewsPage, renderSvelteViewsPage } =
  (await import(join(ssr, "server.js"))) as {
    renderVuePage: () => Promise<string>;
    renderSveltePage: () => string;
    renderVueViewsPage: () => Promise<string>;
    renderSvelteViewsPage: () => string;
  };
await rm(ssr, { recursive: true });
const pages: [string, string, string][] = [
  ["react", renderToString(createElement(ReactApp)), "react-client"],
  ["preact", render(h(PreactApp, null)), "preact-client"],
  ["vue", await renderVuePage(), "vue-client"],
  ["svelte", renderSveltePage(), "svelte-client"],
  ["solid", renderSolid(() => SolidApp()), "solid-client"],
  // The same pages with a site's item view, written in the framework (D124): pages of their own,
  // so that the size configuration measures the pages that register nothing.
  ["react-views", renderToString(createElement(ReactViewsApp)), "react-views-client"],
  ["preact-views", render(h(PreactViewsApp, null)), "preact-views-client"],
  ["vue-views", await renderVueViewsPage(), "vue-views-client"],
  ["svelte-views", renderSvelteViewsPage(), "svelte-views-client"],
  ["solid-views", renderSolid(() => SolidViewsApp()), "solid-views-client"],
];
for (const [name, body, client] of pages) {
  await mkdir(join(out, name), { recursive: true });
  await writeFile(
    join(out, name, "index.html"),
    page(`${name} wrappers`, body, client, "", name.endsWith("-views") ? STATIC_SHEET : ""),
  );
}
// A third party's extensions (tests/ext.spec.ts): plain HTML, one script, the same strict policy;
// the last playground's notes and the text after its code are set from the script. Its elements load
// at once, not when they come near the view: the test is of what they do then.
const extBody = `<paidia-playground load="eager" id="marked" language="echo" base="/paidia/" data-acme-mark><pre><code class="language-echo">echo "marked"</code></pre></paidia-playground>
<paidia-control load="eager" for="marked" name="acme.shout"></paidia-control>
<paidia-output load="eager" for="marked" output="rich"></paidia-output>
<paidia-playground load="eager" id="plain" language="echo" base="/paidia/" toolbar="run acme.shout"><pre><code class="language-echo">echo "plain"</code></pre></paidia-playground>
<paidia-control load="eager" for="plain" name="acme.shout"></paidia-control>
<paidia-output load="eager" for="plain" output="rich"></paidia-output>
<paidia-playground load="eager" id="late" language="echo" base="/paidia/" toolbar="run acme.late"><pre><code class="language-echo">echo "late"</code></pre></paidia-playground>
<paidia-output load="eager" for="late" output="rich"></paidia-output>
<paidia-playground load="eager" id="noted" language="echo" base="/paidia/"><pre><code class="language-echo">echo "noted"</code></pre></paidia-playground>
<paidia-playground load="eager" id="gated" language="echo" base="/paidia/"><pre><code class="language-echo">echo "gated"</code></pre><template data-file="planted.echo">planted</template></paidia-playground>`;
await mkdir(join(out, "ext"), { recursive: true });
await writeFile(
  join(out, "ext", "index.html"),
  page("third-party extensions", extBody, "ext-client", ENFORCED),
);
// The pages of tests/dist.spec.ts (D135): a bundle with the model, the elements and the site's own
// CodeMirror, under Trusted Types with the one policy a bundle needs; that mistake, a second copy
// beside a script tag; and a wrapper beside a script tag, which is none.
const playground = (id: string, attributes = "") =>
  `<paidia-playground id="${id}" language="echo"${attributes}><pre><code class="language-echo">echo "${id}"</code></pre></paidia-playground>`;
for (const [name, html] of [
  [
    "bundle",
    page(
      "a bundle",
      `${playground("lesson")}${playground("remote", ' remote="school"')}<output id="model"></output>`,
      "bundle-client",
      "; require-trusted-types-for 'script'; trusted-types paidia",
    ),
  ],
  [
    "two-copies",
    page(
      "two copies",
      `${playground("first")}<button type="button" id="second">Start the second copy</button><output id="configured"></output><output id="ran"></output>`,
      "bundle-second",
      "",
      SCRIPT_TAG,
    ),
  ],
  ["tag-and-wrapper", page("a script tag and a wrapper", "", "bundle-wrapper", "", SCRIPT_TAG)],
] as const) {
  await mkdir(join(out, name), { recursive: true });
  await writeFile(join(out, name, "index.html"), html);
}
await cp(playgrounds, join(out, "paidia"), { recursive: true });

// Two sites of the Vite plugin (tests/dist.spec.ts), each with its own copy of the directory: below a
// `base` of Vite's, and at a `base` of the plugin's.
process.env["NODE_ENV"] = "production";
for (const [name, base, options] of [
  ["vite-base", "/docs/", {}],
  ["plugin-base", "/", { base: "/play/" }],
] as const)
  await build({
    configFile: false,
    logLevel: "warn",
    root: join(import.meta.dirname, "src/moved"),
    base,
    plugins: [paidia({ dir: playgrounds, ...options })],
    build: { outDir: join(out, "moved", name, base), emptyOutDir: true, target: "es2022" },
  });

// A page that a reader opens from a disk (tests/dist.spec.ts): one classic script, with the languages that
// `paidia pack --module` wrote into .paidia-pack/, and the package's sheet beside it.
await build({
  configFile: false,
  logLevel: "warn",
  build: {
    outDir: join(out, "offline"),
    emptyOutDir: true,
    target: "es2022",
    lib: {
      entry: join(import.meta.dirname, "src/offline/client.ts"),
      formats: ["iife"],
      name: "offline",
      fileName: () => "client.js",
    },
  },
});
await cp(
  join(import.meta.dirname, "node_modules/@paidia/core/dist/element/static.css"),
  join(out, "offline", "static.css"),
);
await writeFile(
  join(out, "offline", "index.html"),
  `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>From a disk</title>
    <link rel="stylesheet" href="static.css" />
  </head>
  <body>
    ${playground("lesson")}
    <paidia-playground id="hostile" language="escape">go</paidia-playground>
    <script src="client.js"></script>
  </body>
</html>
`,
);

// Each wrapper's own module, as a site's production build keeps it: the wrapper bundled alone,
// minified, with its framework and `@paidia/core` left out (brotli bytes, which
// tests/configurations.spec.ts prints).
process.env["NODE_ENV"] = "production";
const alone = join(import.meta.dirname, "dist-alone");
await mkdir(alone, { recursive: true });
const modules: Record<string, number> = {};
// `all`: every export of the wrapper. `components`: only `Playground`, as a page that draws no
// item view or control view of its own imports it; the views' code is gone from it (D124).
for (const [suffix, exported] of [
  ["", "*"],
  ["-components", "{ Playground }"],
] as const)
  for (const name of ["react", "preact", "vue", "svelte", "solid"]) {
    const entry = join(alone, `${name}${suffix}.ts`);
    await writeFile(entry, `export ${exported} from "@paidia/${name}";\n`);
    const result = await build({
      configFile: false,
      logLevel: "silent",
      plugins: [vue(), svelte()],
      build: {
        write: false,
        minify: true,
        target: "es2022",
        lib: { entry, formats: ["es"], fileName: name },
        rolldownOptions: {
          external: (id: string) =>
            id !== `@paidia/${name}` &&
            /^(react|react-dom|preact|vue|svelte|solid-js|@solidjs|@paidia\/core)(\/|$)/.test(id),
        },
      },
    });
    const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) =>
      "output" in r ? r.output : [],
    );
    modules[`${name}${suffix}`] = outputs.reduce(
      (sum, o) => sum + (o.type === "chunk" ? brotliCompressSync(o.code).length : 0),
      0,
    );
  }
await rm(alone, { recursive: true, force: true });
await writeFile(join(out, "wrapper-modules.json"), JSON.stringify(modules));
