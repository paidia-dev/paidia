// Builds the site of a consuming project that uses the React, Preact, Vue, Svelte and Solid
// wrappers (docs/plan.md D87, D89, D127): Vite bundles the client of each page, Node renders each
// page on the server (the way a framework's server rendering would) into its HTML, and the
// built playgrounds directory is copied in at /paidia/. The Vue and Svelte pages are
// single-file components, which Vite's server build compiles for the render.
//
//   PLAYGROUNDS_DIR=<built directory> node build.ts <out>
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { h } from "preact";
import { render } from "preact-render-to-string";
import { generateHydrationScript, renderToString as renderSolid } from "@solidjs/web";
import { createHash } from "node:crypto";
import vue from "@vitejs/plugin-vue";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { build } from "vite";
import { App as PreactApp } from "./src/preact/App.ts";
import { App as SolidApp } from "./src/solid/App.ts";
import { App as ReactApp } from "./src/react/App.ts";

const [out] = process.argv.slice(2);
const playgrounds = process.env["PLAYGROUNDS_DIR"];
if (!out || !playgrounds) {
  console.error("usage: PLAYGROUNDS_DIR=<dir> build.ts <out>");
  process.exit(2);
}

const output = { entryFileNames: "assets/[name].js", chunkFileNames: "assets/[name]-[hash].js" };

// Vite reads NODE_ENV once it is set, so each build sets its own.
process.env["NODE_ENV"] = "production";
await build({
  configFile: false,
  logLevel: "warn",
  build: {
    outDir: out,
    emptyOutDir: true,
    target: "es2022",
    rollupOptions: {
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
  plugins: [vue(), svelte({ compilerOptions: { dev: true } })],
  build: {
    outDir: out,
    emptyOutDir: false,
    target: "es2022",
    rollupOptions: {
      input: {
        "vue-client": join(import.meta.dirname, "src/vue/client.ts"),
        "svelte-client": join(import.meta.dirname, "src/svelte/client.ts"),
        "solid-client": join(import.meta.dirname, "src/solid/client.ts"),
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

const page = (title: string, body: string, client: string) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="${client === "solid-client" ? policy.replace("script-src 'self'", `script-src 'self' 'sha256-${hydrationHash}'`) : policy}" />
    <title>${title}</title>
    ${client === "solid-client" ? hydration : ""}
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
const { renderVuePage, renderSveltePage } = (await import(join(ssr, "server.js"))) as {
  renderVuePage: () => Promise<string>;
  renderSveltePage: () => string;
};
await rm(ssr, { recursive: true });
const pages: [string, string, string][] = [
  ["react", renderToString(createElement(ReactApp)), "react-client"],
  ["preact", render(h(PreactApp, null)), "preact-client"],
  ["vue", await renderVuePage(), "vue-client"],
  ["svelte", renderSveltePage(), "svelte-client"],
  ["solid", renderSolid(() => SolidApp()), "solid-client"],
];
for (const [name, body, client] of pages) {
  await mkdir(join(out, name), { recursive: true });
  await writeFile(join(out, name, "index.html"), page(`${name} wrappers`, body, client));
}
await cp(playgrounds, join(out, "paidia"), { recursive: true });
